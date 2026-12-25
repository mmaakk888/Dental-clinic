<?php
declare(strict_types=1);
namespace Clinic;
require_once __DIR__.'/catalog-validation.php';
require_once __DIR__.'/campaigns.php';
require_once __DIR__.'/prescription-validation.php';

final class Domain {
    public Store $store;
    public function __construct(public DB $db,public array $config){$this->store=new Store($db);}
    private function settings():array{return $this->db->get('settings',[]);}
    private function updateSettings(string $key,mixed $value):void{$s=$this->settings();$s[$key]=$value;$this->db->set('settings',$s);}
    private function existing(string $table,string $recordId):array {
        if(!in_array($table,['dc_labs','dc_lab_cases','dc_expenses','dc_contacts','dc_appointments','dc_visits','dc_material_usages'],true))reject();
        $r=$this->db->one('SELECT * FROM '.$table.' WHERE id=?',[id($recordId)]);if(!$r||!empty($r['archived']))reject('السجل غير موجود أو مؤرشف.',404);return $r;
    }
    private function payload(string $table,string $recordId,array $value):void{$this->db->q('UPDATE '.$table.' SET payload=? WHERE id=?',[json($value),$recordId]);}
    private function consentFinance(array $u):void{if(!owner($u)&&($u['permissions']['patientFinance']??false)!==true)reject('الحساب لا يملك صلاحية حسابات المريض.',403);}
    private function totalPatientReceipts(string $patientId):int{return (int)($this->db->one('SELECT COALESCE(SUM(amount_cents),0) AS n FROM dc_receipts WHERE patient_id=?',[$patientId])['n'])+(int)$this->db->one('SELECT COALESCE(SUM(historical_paid_cents),0) AS n FROM dc_visits WHERE patient_id=?',[$patientId])['n'];}
    private function addReceipt(array $u,array $patient,?array $visit,int $amount,string $date,string $note=''):void {
        if($amount<=0)reject('اكتب مبلغًا موجبًا.');$all=(int)$this->db->one('SELECT COALESCE(SUM(total_cents),0) AS n FROM dc_visits WHERE patient_id=? AND archived=0',[$patient['id']])['n'];
        $remaining=$all-$this->totalPatientReceipts($patient['id']);
        if($visit){$paid=(int)$this->db->one('SELECT COALESCE(SUM(amount_cents),0) AS n FROM dc_receipts WHERE visit_id=?',[$visit['id']])['n'];$historical=(int)($this->db->one('SELECT historical_paid_cents FROM dc_visits WHERE id=?',[$visit['id']])['historical_paid_cents']??0);$remaining=min($remaining,(int)$visit['total_cents']-$paid-$historical);}
        if($amount>$remaining)reject('الدفعة أكبر من المتبقي الحالي؛ حدّث الحساب.',409);
        $payment=['id'=>uuid(),'amount'=>$amount/100,'date'=>day($date),'note'=>text($note),'paymentMethod'=>'cash','createdAt'=>now(),'recordedBy'=>$u['id']];
        $this->db->q('INSERT INTO dc_receipts(id,patient_id,visit_id,amount_cents,paid_date,payload) VALUES (?,?,?,?,?,?)',[$payment['id'],$patient['id'],$visit['id']??null,$amount,$date,json($payment)]);
    }
    public function visit(array $user,string $file,array $s):string {
        permit($user,'visit.save');$p=$this->store->patient($file);$date=day($s['date']??'');$settings=$this->settings();$exam=money($s['examinationFee']??0);
        if($exam!==0&&$exam!==money($settings['serviceCatalog']['examinationFee']??100))reject('تغيّر سعر الكشف؛ حدّث الأسعار.',409);
        $services=$s['services']??[];if(!is_array($services)||count($services)>64)reject('قائمة خدمات غير صالحة.');$total=$exam;
        foreach($services as &$service){if(!is_array($service))reject();$name=text($service['name']??'',191);if(!$name)reject('اسم الخدمة مطلوب.');if($this->prostheticName($name,$settings))reject('التركيبات لا تُسجَّل من تسجيل الخدمة. سجّلها من قسم التركيبات داخل ملف المريض، ولو الزيارة مسجّلة بالفعل اربط التركيبة بالجلسة السابقة من هناك.');$price=money($service['price']??null);$total+=$price;$tooth=isset($service['tooth'])?teeth([$service['tooth']])[0]:null;$service=['id'=>uuid(),'name'=>$name,'price'=>$price/100,'tooth'=>$tooth];}unset($service);
        if(!$services&&$exam===0)reject('أضف خدمة أو كشفًا.');if(isset($s['amount'])&&money($s['amount'])!==$total)reject('إجمالي الزيارة غير متطابق.');
        $paid=money($s['paid']??0);if($paid>$total)reject('المدفوع أكبر من الإجمالي.');if($paid>0){permit($user,'receipt.add');$this->consentFinance($user);}
        $visitId=uuid();$teeth=teeth($s['teethIds']??[]);
        foreach($services as $service)if(!empty($service['tooth'])&&!in_array($service['tooth'],$teeth,true))$teeth[]=$service['tooth'];
        $record=['id'=>$visitId,'type'=>text($s['type']??'خدمة',191),'date'=>$date,'amount'=>$total/100,'paid'=>0,'remain'=>$total/100,'services'=>$services,'examinationFee'=>$exam/100,'treatmentFee'=>($total-$exam)/100,'teethIds'=>$teeth,'tooth'=>count($teeth)===1?$teeth[0]:null,'visitNotes'=>text($s['visitNotes']??''),'treatmentStage'=>text($s['treatmentStage']??'single',32),'rootCanalStatus'=>text($s['rootCanalStatus']??'',100),'visitStatus'=>text($s['visitStatus']??'completed',32),'paymentMethod'=>'cash'];
        foreach(['chiefComplaint','diagnosis','procedurePerformed','prescriptionNotes','doctorName','time','toothLabel','toothNum'] as $field)if(isset($s[$field]))$record[$field]=text($s[$field]);$record['isWalkIn']=($s['isWalkIn']??false)===true;$record['createdAt']=now();
        $this->db->q('INSERT INTO dc_visits(id,patient_id,visit_date,total_cents,payload) VALUES (?,?,?,?,?)',[$visitId,$p['id'],$date,$total,json($record)]);
        if($paid)$this->addReceipt($user,$p,['id'=>$visitId,'total_cents'=>$total],$paid,$date);
        return $visitId;
    }
    private function appointment(array $u,array $a):void {
        permit($u,'appointment.save');$patient=$this->store->patient((string)($a['patientId']??''));$date=day($a['date']??'');$time=text($a['time']??'',5);if(!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D',$time))reject('وقت غير صالح.');$start=(int)substr($time,0,2)*60+(int)substr($time,3,2);$duration=$a['durationMinutes']??30;if(!is_int($duration)||$duration<5||$duration>720||$start+$duration>1440)reject('مدة الموعد غير صالحة.');
        $key=isset($a['id'])?id($a['id']):uuid();$old=isset($a['id'])?$this->existing('dc_appointments',$key):null;$status=$old['status']??'scheduled';
        foreach($this->db->q("SELECT id,start_minute,duration_minutes FROM dc_appointments WHERE appointment_date=? AND status NOT IN ('cancelled','apologized','no_show')",[$date])->fetchAll() as $slot)if($slot['id']!==$key&&$start<(int)$slot['start_minute']+(int)$slot['duration_minutes']&&(int)$slot['start_minute']<$start+$duration)reject('الموعد يتعارض مع حجز آخر.',409);
        $p=$this->store->profile($patient);$a=array_merge($a,['id'=>$key,'patientId'=>$p['id'],'fileNo'=>!empty($p['withoutFile'])?'':$p['id'],'withoutFile'=>!empty($p['withoutFile']),'patientName'=>$p['name'],'mobile'=>$p['mobile'],'date'=>$date,'time'=>$time,'durationMinutes'=>$duration,'status'=>$status]);unset($a['reminderSentAt']);
        if($old)$this->db->q('UPDATE dc_appointments SET patient_id=?,appointment_date=?,start_minute=?,duration_minutes=?,payload=? WHERE id=?',[$patient['id'],$date,$start,$duration,json($a),$key]);
        else $this->db->q('INSERT INTO dc_appointments(id,patient_id,appointment_date,start_minute,duration_minutes,status,payload) VALUES (?,?,?,?,?,?,?)',[$key,$patient['id'],$date,$start,$duration,$status,json($a)]);
    }
    private function prosthetic(array $u,array $input):void {
        permit($u,'prosthetic.order');$p=$this->store->patient((string)($input['patientId']??''));if(!empty($this->store->profile($p)['withoutFile']))reject('افتح ملفًا مرقمًا قبل تسجيل تركيبة.');$settings=$this->settings();$material=text($input['material']??'',191);$price=$settings['serviceCatalog']['crownPrices'][$material]??null;if($price===null)reject('سعر التركيبة غير مضبوط.');
        $routes=$settings['prostheticRouting']??[];$kind=$input['kind']??'fixed';if(!in_array($kind,['fixed','removable'],true))reject('نوع تركيبة غير صالح.');$route=null;
        foreach($routes['overrides']??[] as $candidate)if($candidate['kind']===$kind&&$candidate['material']===$material)$route=$candidate;
        $labId=$route['labId']??$routes['defaultLabs'][$kind]??null;if(!$labId)reject('حدد المعمل الافتراضي لهذه التركيبة في الإعدادات.');$lab=$this->existing('dc_labs',id($labId));$l=decode($lab['payload']);$costs=[];
        foreach($l['services']??[] as $service)if(($service['category']??'')===$kind&&($route?($service['id']??'')===$route['labServiceId']:($service['name']??'')===$material))$costs[]=$service;
        $cost=count($costs)===1?$costs[0]:null;
        if(!$cost)reject('خامة المعمل الافتراضي غير موجودة.');$units=$input['units']??null;if(!is_int($units)||$units<1||$units>100)reject('عدد الوحدات غير صالح.');
        $unitPrice=money($input['unitPrice']??$input['expectedUnitPrice']??$price);if(isset($input['expectedUnitPrice'])&&money($input['expectedUnitPrice'])!==money($price))reject('تغيّر السعر؛ حدّث القائمة.',409);
        $exam=money($input['examinationFee']??0);if($exam!==0&&$exam!==money($settings['serviceCatalog']['examinationFee']??100))reject('الكشف غير متطابق.');$total=$unitPrice*$units+$exam;$paid=money($input['paid']??0);if($paid>$total)reject('المدفوع أكبر من المطلوب.');
        $selected=teeth($input['teethIds']??[]);if($kind==='fixed'&&count($selected)&&count($selected)!==$units)reject('مواضع الأسنان يجب أن تساوي عدد الكراونات أو تُترك دون تحديد.');
        $sessionId=uuid();$date=day($input['date']??'');$title=($kind==='fixed'?'تركيبات - ثابتة':'تركيبات - متحركة').' · '.$material.' ('.$units.' '.($kind==='fixed'?'كراون':'وحدة').')';$services=[['id'=>uuid(),'name'=>$title,'price'=>$unitPrice*$units/100,'tooth'=>count($selected)===1?$selected[0]:null]];
        $session=['id'=>$sessionId,'type'=>$material,'date'=>$date,'amount'=>$total/100,'paid'=>0,'remain'=>$total/100,'examinationFee'=>$exam/100,'treatmentFee'=>$unitPrice*$units/100,'services'=>$services,'teethIds'=>$input['teethIds']??[],'prosthetic'=>['kind'=>$kind,'material'=>$material,'units'=>$units,'unitPrice'=>$unitPrice/100],'paymentMethod'=>'cash','visitNotes'=>text($input['note']??'')];
        $this->db->q('INSERT INTO dc_visits(id,patient_id,visit_date,total_cents,payload) VALUES (?,?,?,?,?)',[$sessionId,$p['id'],$date,$total,json($session)]);
        if($paid){permit($u,'receipt.add');$this->consentFinance($u);$this->addReceipt($u,$p,['id'=>$sessionId,'total_cents'=>$total],$paid,$date);}
        if(!is_numeric($cost['price']??null)||(float)$cost['price']<=0)reject('سعر المعمل غير محدد لهذه الخامة في «'.$l['name'].'»؛ حدده من الإعدادات ← أسعار المعامل قبل حفظ التركيبة.');$billing=$cost['billingBasis']??'per-unit';$labTotal=money($cost['price']??null)*($billing==='per-case'?1:$units);$profile=$this->store->profile($p);
        $case=['id'=>$sessionId,'linkedSessionId'=>$sessionId,'patientId'=>$profile['id'],'fileNo'=>$profile['id'],'patientName'=>$profile['name'],'labId'=>$lab['id'],'labName'=>$l['name'],'labServiceId'=>$cost['id'],'type'=>$kind==='fixed'?'تركيبة ثابتة':'تركيبة متحركة','subType'=>$material,'units'=>$units,'unitLabel'=>$cost['unitLabel']??'وحدة','labTotal'=>$labTotal/100,'labPaid'=>0,'patientTotal'=>$total/100,'patientPaid'=>$paid/100,'date'=>$date,'teethIds'=>$input['teethIds']??[],'status'=>'pending','paymentsLog'=>[],'note'=>text($input['note']??'')];
        $session['type']=$title;$session['visitStatus']='follow_up';$session['treatmentStage']='first';$this->payload('dc_visits',$sessionId,$session);$case['creationFingerprint']=hash('sha256',json($input));$case['type']=$kind==='fixed'?'ثابت':'متحرك';
        if(!empty($input['deliveryExpectedDate'])){$case['deliveryExpectedDate']=day($input['deliveryExpectedDate']);if($case['deliveryExpectedDate']<$date)reject('موعد الاستلام قبل التسجيل.');}
        $this->db->q('INSERT INTO dc_lab_cases(id,patient_id,visit_id,lab_id,total_cost_cents,payload) VALUES (?,?,?,?,?,?)',[$sessionId,$p['id'],$sessionId,$lab['id'],$labTotal,json($case)]);
    }
    private function labPay(string $labId,?string $caseId,int $amount,string $date,string $actor,string $note=''):void {
        if($amount<=0)reject('المبلغ غير صالح.');$this->existing('dc_labs',$labId);$rows=$this->db->q('SELECT * FROM dc_lab_cases WHERE lab_id=? ORDER BY id',[$labId])->fetchAll();$remaining=0;$selected=[];
        usort($rows,fn($a,$b)=>strcmp(decode($a['payload'])['date']??'',decode($b['payload'])['date']??'')?:strcmp($a['id'],$b['id']));
        foreach($rows as $r){if($caseId!==null&&$r['id']!==$caseId)continue;$v=decode($r['payload']);if(!empty($v['cancelledAt']))continue;$due=(int)$r['total_cost_cents']-money($v['labPaid']??0);$remaining+=$due;$selected[]=[$r,$v,$due];}if($amount>$remaining)reject('الدفعة تتجاوز مستحق المعمل.',409);
        $pid=uuid();$receipt=['id'=>$pid,'amount'=>$amount/100,'date'=>$date,'paymentMethod'=>'cash','createdAt'=>now(),'recordedBy'=>$actor,'note'=>$note];$this->db->q('INSERT INTO dc_lab_payments(id,lab_id,amount_cents,paid_date,payload) VALUES (?,?,?,?,?)',[$pid,$labId,$amount,$date,json($receipt)]);
        foreach($selected as [$r,$v,$due]){if(!$amount)break;$n=min($due,$amount);if(!$n)continue;$amount-=$n;$v['labPaid']=(money($v['labPaid']??0)+$n)/100;$v['paymentsLog'][]=array_merge($receipt,['amount'=>$n/100]);$this->payload('dc_lab_cases',$r['id'],$v);$this->db->q('INSERT INTO dc_lab_allocations(payment_id,case_id,amount_cents) VALUES (?,?,?)',[$pid,$r['id'],$n]);}
    }
    /** A prosthetic typed into the manual service form is refused here, so no client can slip one in. */
    private function prostheticName(string $name,array $settings):bool {
        $normalized=preg_replace('/\s+/u',' ',trim($name))??'';
        if($normalized==='')return false;
        if(mb_strpos($normalized,'تركيب')===0)return true;
        foreach(array_keys($settings['serviceCatalog']['crownPrices']??[]) as $material)if((preg_replace('/\s+/u',' ',trim((string)$material))??'')===$normalized)return true;
        return false;
    }
    private function cancelReason(array $args):string {
        $reason=text($args['reason']??'',300);if(mb_strlen(trim($reason))<3)reject('اكتب سبب الإلغاء في جملة قصيرة.');
        return trim($reason);
    }
    /** Reverses one receipt in the ledger columns so every total drops it, while the record stays visible. */
    private function reverseReceipt(array $u,array $row,string $reason,string $source):void {
        $p=decode($row['payload']);if(!empty($p['voidedAt']))return;
        $p['originalAmount']=(int)$row['amount_cents']/100;$p['voidedAt']=now();$p['voidReason']=$reason;$p['voidedBy']=$u['id'];$p['voidSource']=$source;
        $this->db->q('UPDATE dc_receipts SET amount_cents=0,payload=? WHERE id=?',[json($p),$row['id']]);
    }
    private function cancelVisit(array $u,array $args):void {
        $reason=$this->cancelReason($args);$visit=$this->existing('dc_visits',(string)($args['id']??''));$v=decode($visit['payload']);
        if(!empty($v['cancelledAt']))reject('الزيارة ملغاة بالفعل.',409);
        foreach($this->db->q('SELECT id,payload FROM dc_lab_cases WHERE visit_id=?',[$visit['id']])->fetchAll() as $caseRow){$case=decode($caseRow['payload']);if(empty($case['cancelledAt']))reject('ألغِ حالة المعمل المرتبطة بهذه الزيارة أولًا.',409);}
        $v['originalAmount']=$v['amount']??(int)$visit['total_cents']/100;
        $v['cancelledAt']=now();$v['cancelReason']=$reason;$v['cancelledBy']=$u['id'];$v['amount']=0;$v['remain']=0;$v['paid']=0;
        $this->db->q('UPDATE dc_visits SET total_cents=0,historical_paid_cents=0,payload=? WHERE id=?',[json($v),$visit['id']]);
        foreach($this->db->q('SELECT * FROM dc_receipts WHERE visit_id=?',[$visit['id']])->fetchAll() as $receipt)$this->reverseReceipt($u,$receipt,$reason,'إلغاء زيارة');
    }
    private function cancelReceipt(array $u,array $args):void {
        $reason=$this->cancelReason($args);$row=$this->db->one('SELECT * FROM dc_receipts WHERE id=?',[id((string)($args['id']??''))]);
        if(!$row)reject('الدفعة غير موجودة.',404);$p=decode($row['payload']);
        if(!empty($p['voidedAt']))reject('الدفعة ملغاة بالفعل.',409);
        if($row['visit_id']!==null){$visit=$this->db->one('SELECT payload FROM dc_visits WHERE id=?',[$row['visit_id']]);$v=$visit?decode($visit['payload']):[];if(!empty($v['cancelledAt']))reject('الزيارة ملغاة بالفعل؛ الدفعة ملغاة معها.',409);}
        $this->reverseReceipt($u,$row,$reason,'إلغاء دفعة');
    }
    private function cancelLabCase(array $u,array $args):void {
        $reason=$this->cancelReason($args);$row=$this->existing('dc_lab_cases',(string)($args['id']??''));$case=decode($row['payload']);
        if(!empty($case['cancelledAt']))reject('الحالة ملغاة بالفعل.',409);
        $paid=money($case['labPaid']??0);if($paid>0)reject('سُدّد للمعمل على هذه الحالة؛ لا يمكن إلغاؤها قبل تسوية المدفوع مع المعمل.',409);
        $case['originalLabTotal']=$case['labTotal']??(int)$row['total_cost_cents']/100;
        $case['labTotal']=0;$case['status']='cancelled';$case['cancelledAt']=now();$case['cancelReason']=$reason;$case['cancelledBy']=$u['id'];
        $this->db->q('UPDATE dc_lab_cases SET total_cost_cents=0,payload=? WHERE id=?',[json($case),$row['id']]);
    }
    /** Undo a mistaken cancellation: the record, its money and its receipts come back exactly as they were. */
    private function restoreVisit(array $u,array $args):void {
        $row=$this->db->one('SELECT * FROM dc_visits WHERE id=?',[id((string)($args['id']??''))]);
        if(!$row)reject('الزيارة غير موجودة.',404);
        $v=decode($row['payload']);if(empty($v['cancelledAt']))reject('الزيارة ليست ملغاة.',409);
        $total=money($v['originalAmount']??0);
        unset($v['cancelledAt'],$v['cancelReason'],$v['cancelledBy'],$v['originalAmount']);
        $v['amount']=$total/100;$v['remain']=$total/100;
        $this->db->q('UPDATE dc_visits SET total_cents=?,payload=? WHERE id=?',[$total,json($v),$row['id']]);
        foreach($this->db->q('SELECT * FROM dc_receipts WHERE visit_id=?',[$row['id']])->fetchAll() as $receipt){
            $p=decode($receipt['payload']);if(empty($p['voidedAt'])||($p['voidSource']??'')!=='إلغاء زيارة')continue;
            $amount=money($p['originalAmount']??0);
            unset($p['voidedAt'],$p['voidReason'],$p['voidedBy'],$p['voidSource'],$p['originalAmount']);
            $p['amount']=$amount/100;
            $this->db->q('UPDATE dc_receipts SET amount_cents=?,payload=? WHERE id=?',[$amount,json($p),$receipt['id']]);
        }
    }
    public function apply(array $u,string $action,array $args):mixed {
        switch($action){
        case 'patient.save':permit($u,$action);return $this->store->saveProfile($args['value'],$args['originalId']??null);
        case 'patient.delete':permit($u,$action);$p=$this->store->patient($args['id']);
            if(!empty(decode($p['payload'])['prescriptions']))reject('لا يمكن أرشفة ملف له روشتات محفوظة؛ احتفظ به للمراجعة.');
            if($this->db->one('SELECT id FROM dc_visits WHERE patient_id=?',[$p['id']])){
                foreach($this->db->q('SELECT payload FROM dc_visits WHERE patient_id=?',[$p['id']])->fetchAll() as $visitRow){$visit=decode($visitRow['payload']);if(empty($visit['cancelledAt']))reject('لا يمكن أرشفة ملف فيه زيارة غير ملغاة؛ ألغِ زياراته أولًا أو احتفظ به للمراجعة.');}
                $collected=(int)$this->db->one('SELECT COALESCE(SUM(amount_cents),0) AS n FROM dc_receipts WHERE patient_id=?',[$p['id']])['n']+(int)$this->db->one('SELECT COALESCE(SUM(historical_paid_cents),0) AS n FROM dc_visits WHERE patient_id=?',[$p['id']])['n'];
                if($collected>0)reject('لا يمكن أرشفة ملف عليه تحصيل قائم؛ ألغِ الدفعات أولًا.');
            }
            if($this->db->one("SELECT id FROM dc_appointments WHERE patient_id=? AND status NOT IN ('cancelled','apologized','no_show')",[$p['id']]))reject('لا يمكن أرشفة ملف له موعد قائم.');
            $this->db->q('UPDATE dc_patients SET archived=1 WHERE id=?',[$p['id']]);return null;
        case 'visit.save':return $this->visit($u,$args['patientId'],$args['value']);
        case 'visit.restore':permit($u,'visit.cancel');$this->restoreVisit($u,$args);return null;
        case 'patient.restore':permit($u,'patient.delete');$key=text((string)($args['id']??''),128);$row=$this->db->one('SELECT id FROM dc_patients WHERE file_no=? OR id=?',[$key,$key]);if(!$row)reject('الملف غير موجود.',404);$this->db->q('UPDATE dc_patients SET archived=0 WHERE id=?',[$row['id']]);return null;
        case 'contacts.restore':permit($u,'contacts.delete');$row=$this->db->one('SELECT id FROM dc_contacts WHERE id=?',[id((string)($args['id']??''))]);if(!$row)reject('جهة الاتصال غير موجودة.',404);$this->db->q('UPDATE dc_contacts SET archived=0 WHERE id=?',[$row['id']]);return null;
        case 'visit.cancel':permit($u,'visit.cancel');$this->cancelVisit($u,$args);return null;
        case 'receipt.cancel':permit($u,'receipt.cancel');$this->consentFinance($u);$this->cancelReceipt($u,$args);return null;
        case 'lab.cancel':permit($u,'lab.cancel');$this->cancelLabCase($u,$args);return null;
        case 'visit.complete':permit($u,'visit.save');$this->completeTreatment($u,$args);return null;
        case 'rx.save':permit($u,'visit.save');return $this->prescription($u,$args);
        case 'receipt.add':permit($u,$action);$this->consentFinance($u);$p=$this->store->patient($args['patientId']);$v=$this->existing('dc_visits',$args['sessionId']);if($v['patient_id']!==$p['id'])reject();$this->addReceipt($u,$p,$v,money($args['value']['amount']??null),day($args['value']['date']??''));return null;
        case 'walkin.save':$p=$args['patient'];permit($u,'patient.save');if(($p['withoutFile']??false)===true){if(($p['isNew']??false)!==true)reject('اختيار الزيارة بدون ملف غير صالح.');permit($u,'contacts.save');$file=$this->store->unfiledProfile($p);}elseif(($p['isNew']??false)===true)$file=$this->store->saveProfile($p);else $file=$this->store->profile($this->store->patient($p['id']))['id'];$v=$args['visit'];$this->visit($u,$file,['type'=>$v['procedurePerformed']??'زيارة بدون موعد','date'=>date('Y-m-d'),'examinationFee'=>$v['examinationFee']??0,'amount'=>$v['totalFee']??0,'paid'=>$v['paidAmount']??0,'services'=>$v['services']??[],'visitNotes'=>trim(($v['chiefComplaint']??'').' '.($v['diagnosis']??'').' '.($v['visitNotes']??'')),'visitStatus'=>$v['visitStatus']??'completed','chiefComplaint'=>$v['chiefComplaint']??'','diagnosis'=>$v['diagnosis']??'','procedurePerformed'=>$v['procedurePerformed']??'','prescriptionNotes'=>$v['prescriptionNotes']??'','isWalkIn'=>true]);$this->walkinAttendance($file,$v);return $file;
        case 'appointment.save':$this->appointment($u,$args['value']);return null;
        case 'appointment.purge':permit($u,'appointment.status');$row=$this->existing('dc_appointments',$args['id']);if(!in_array((string)($row['status']??''),['cancelled','apologized','no_show'],true))reject('لا يُحذف إلا موعد ملغي أو معتذر عنه.',409);$this->db->q('DELETE FROM dc_appointments WHERE id=?',[$row['id']]);return null;
        case 'appointment.delete':$args['status']='cancelled'; // Status transition, not history deletion.
        case 'appointment.status':permit($u,'appointment.status');$row=$this->existing('dc_appointments',$args['id']);$status=$args['status'];if(!in_array($status,['scheduled','confirmed','waiting','attended','cancelled','no_show','apologized'],true))reject();if(!in_array($status,['cancelled','apologized','no_show'],true))foreach($this->db->q("SELECT * FROM dc_appointments WHERE appointment_date=? AND status NOT IN ('cancelled','apologized','no_show')",[$row['appointment_date']])->fetchAll() as $slot)if($slot['id']!==$row['id']&&(int)$row['start_minute']<(int)$slot['start_minute']+(int)$slot['duration_minutes']&&(int)$slot['start_minute']<(int)$row['start_minute']+(int)$row['duration_minutes'])reject('إعادة الحجز تتعارض مع موعد قائم.',409);$v=decode($row['payload']);$v['status']=$status;$this->db->q('UPDATE dc_appointments SET status=?,payload=? WHERE id=?',[$status,json($v),$row['id']]);return null;
        case 'prosthetic.order':$this->prosthetic($u,$args['value']);return null;
        case 'lab.legacy':permit($u,$action);return $this->legacyLab($args['value'],$u);
        case 'lab.save':permit($u,$action);$v=$args['value'];$key=isset($v['id'])?id($v['id']):uuid();$name=text($v['name']??'',191);if(!$name)reject('اسم المعمل مطلوب.');if(isset($args['value']['id']))$v=array_merge(decode($this->existing('dc_labs',$key)['payload']),$v);$v['services']=$v['services']??[];$v['id']=$key;$v['name']=$name;foreach($v['services']??[] as $cost){id($cost['id']);money($cost['price']);}if(isset($args['value']['id'])){$this->existing('dc_labs',$key);$this->db->q('UPDATE dc_labs SET name=?,payload=? WHERE id=?',[$name,json($v),$key]);}else $this->db->q('INSERT INTO dc_labs(id,name,payload) VALUES (?,?,?)',[$key,$name,json($v)]);return null;
        case 'lab.delete':permit($u,$action);$lab=$this->existing('dc_labs',$args['id']);if($this->db->one('SELECT id FROM dc_lab_cases WHERE lab_id=?',[$lab['id']]))reject('المعمل مرتبط بحسابات؛ لا يمكن حذفه.');$routing=$this->settings()['prostheticRouting']??[];if(in_array($lab['id'],$routing['defaultLabs']??[],true)||count(array_filter($routing['overrides']??[],fn($r)=>($r['labId']??'')===$lab['id'])))reject('غيّر توجيه التركيبات والمعمل الافتراضي قبل حذف المعمل.');$this->db->q('UPDATE dc_labs SET archived=1 WHERE id=?',[$lab['id']]);return null;
        case 'lab.prices':permit($u,$action);$lab=$this->existing('dc_labs',$args['labId']);$v=decode($lab['payload']);foreach($args['services'] as $service){id($service['id']);money($service['price']);}$v['services']=$args['services'];$this->payload('dc_labs',$lab['id'],$v);return null;
        case 'lab.payment':permit($u,$action);$case=isset($args['caseId'])?$this->existing('dc_lab_cases',$args['caseId']):null;$this->labPay($case['lab_id']??id($args['labId']),$case['id']??null,money($args['amount']),day($args['date']??date('Y-m-d')),$u['id'],text($args['note']??''));return null;
        case 'lab.progress':permit($u,$action);$this->progress($u,$args['value']);return null;
        case 'contacts.save':permit($u,$action);$v=$args['value'];$name=text($v['name']??'',200);$mobile=text($v['mobile']??'',60);$normalized=phone($mobile);if(!$name||!preg_match('/^[1-9]\d{7,14}$/D',$normalized))reject('راجع الاسم والهاتف.');$original=$args['original']['id']??null;$key=$original?id($original):uuid();foreach($this->db->q('SELECT id FROM dc_contacts WHERE phone=? AND archived=0',[$normalized])->fetchAll() as $same)if($same['id']!==$key)reject('هذا الرقم موجود في جهات الاتصال؛ عدّل السجل الموجود.',409);$v=['id'=>$key,'name'=>$name,'mobile'=>$mobile,'notes'=>text($v['notes']??''),'createdAt'=>$original?decode($this->existing('dc_contacts',$key)['payload'])['createdAt']:now()];if($original)$this->db->q('UPDATE dc_contacts SET name=?,phone=?,payload=? WHERE id=?',[$name,$normalized,json($v),$key]);else $this->db->q('INSERT INTO dc_contacts(id,name,phone,payload) VALUES (?,?,?,?)',[$key,$name,$normalized,json($v)]);return null;
        case 'contacts.delete':permit($u,$action);$contact=$this->existing('dc_contacts',$args['id']);foreach($this->db->q('SELECT payload FROM dc_patients WHERE archived=0')->fetchAll() as $person)if((decode($person['payload'])['contactId']??'')===$contact['id'])reject('جهة الاتصال مرتبطة بزيارات أو حسابات؛ لا يمكن حذفها.');$this->db->q('UPDATE dc_contacts SET archived=1 WHERE id=?',[$args['id']]);return null;
        case 'settings.identity':permit($u,$action);$v=$args['value'];$name=text($v['clinicName']??'',100);if(!$name)reject('اسم العيادة مطلوب.');$this->updateSettings('clinicName',$name);$theme=$v['theme']??[];foreach(['primary','secondary','accent','background'] as $k)if(!preg_match('/^#[0-9a-fA-F]{6}$/D',$theme[$k]??''))reject('لون غير صالح.');if(!empty($theme['customFontUrl'])&&!str_starts_with($theme['customFontUrl'],'https://'))reject('رابط خط غير آمن.');$this->updateSettings('theme',$theme);$this->updateSettings('clinicLogo',$this->image($v['clinicLogo']??null,'logo','clinic'));return null;
        case 'settings.content':permit($u,$action);$v=$args['value'];if(!is_array($v['labels']??null)||!is_array($v['tileOrder']??null))reject();$this->updateSettings('content',$v);return null;
        case 'settings.catalog':permit($u,$action);$v=validateCatalogSettings($args['value']??null,$this->settings()['serviceCatalog']??[]);$this->updateSettings('serviceCatalog',$v);return null;
        case 'settings.routing':permit($u,$action);$v=$args['value'];if(!is_array($v)||!is_array($v['defaultLabs']??null)||!is_array($v['overrides']??null))reject();foreach($v['defaultLabs'] as $kind=>$lab){if(!in_array($kind,['fixed','removable'],true))reject();if($lab)$this->existing('dc_labs',id($lab));}foreach($v['overrides'] as $route){$lab=decode($this->existing('dc_labs',id($route['labId']??''))['payload']);$matches=array_filter($lab['services']??[],fn($r)=>$r['id']===($route['labServiceId']??'')&&$r['category']===($route['kind']??''));if(count($matches)!==1||!array_key_exists($route['material']??'',$this->settings()['serviceCatalog']['crownPrices']??[]))reject('توجيه تركيبة غير مرتبط بفهرس المعمل والأسعار.');}$this->updateSettings('prostheticRouting',$v);return null;
        case 'settings.whatsapp':permit($u,$action);$v=validateWhatsAppSettings($args['value']??null);$this->updateSettings('whatsappSettings',$v);return null;
        case 'settings.prescription':permit($u,$action);$this->updateSettings('prescriptionTemplate',validatePrescriptionTemplate($args['value']??null));return null;
        case 'settings.drugs':permit($u,$action);if(!is_array($args['value'])||count($args['value'])>500)reject();foreach($args['value'] as $drug){id($drug['id']);text($drug['name'],191);}$this->updateSettings('drugCatalog',$args['value']);return null;
        case 'campaign.save':permit($u,$action);return $this->saveCampaign($u,$args['value']??null);
        case 'campaign.recipient':permit($u,$action);$this->campaignRecipientStatus($u,$args);return null;
        case 'campaign.archive':permit($u,$action);$row=$this->db->one('SELECT * FROM dc_campaigns WHERE id=?',[id((string)($args['id']??''))]);if(!$row||!empty($row['archived']))reject('الحملة غير موجودة.',404);$this->db->q('UPDATE dc_campaigns SET archived=1 WHERE id=?',[$row['id']]);return null;
        case 'expense.save':permit($u,$action);$this->expense($args['value'],$u);return null;
        case 'expense.payment':permit($u,'expense.save');$this->expensePayment($args['id'],money($args['amount']),day($args['date']),text($args['note']??''),$u);return null;
        case 'expense.delete':permit($u,$action);$r=$this->existing('dc_expenses',$args['id']);if((int)$r['paid_cents']>0||$this->db->one('SELECT id FROM dc_expense_items WHERE expense_id=?',[$r['id']]))reject('لا يُحذف مصروف له مدفوعات أو مخزون؛ احتفظ بتاريخه.');$this->db->q('UPDATE dc_expenses SET archived=1 WHERE id=?',[$r['id']]);return null;
        case 'material.usage':permit($u,$action);$this->usage($args['value']);return null;
        case 'material.delete':permit($u,$action);$this->existing('dc_material_usages',$args['id']);$this->db->q('UPDATE dc_material_usages SET archived=1 WHERE id=?',[$args['id']]);return null;
        case 'users.save':permit($u,$action);$this->userSave($u,$args);return null;
        case 'users.delete':permit($u,$action);if($args['id']===$u['id'])reject('لا تحذف حسابك الحالي.');$this->db->q('UPDATE dc_users SET is_active=0,credential_version=credential_version+1 WHERE id=?',[id($args['id'])]);return null;
        case 'users.reset':permit($u,$action);$target=id($args['id']);if(!$this->db->one('SELECT id FROM dc_users WHERE id=?',[$target]))reject();$token=hash_hmac('sha256','password-reset:'.$args['_operationId'].':'.$target,$this->config['app_key']);$this->db->q('INSERT INTO dc_password_resets(token_hash,user_id,expires_at) VALUES (?,?,?)',[hash('sha256',$token),$target,time()+3600]);return ['resetUserId'=>$target];
        case 'contacts.import':permit($u,$action);$rows=$args['rows']??null;if(!is_array($rows)||count($rows)>5000)reject();$out=['addedCount'=>0,'duplicateCount'=>0,'invalidCount'=>0];foreach($rows as $row){$normalized=phone(is_string($row['mobile']??null)?$row['mobile']:'');if(!is_string($row['name']??null)||!trim($row['name'])||!preg_match('/^[1-9]\d{7,14}$/D',$normalized)){$out['invalidCount']++;continue;}if($this->db->one('SELECT id FROM dc_contacts WHERE phone=? AND archived=0',[$normalized])){$out['duplicateCount']++;continue;}$this->apply($u,'contacts.save',['value'=>$row]);$out['addedCount']++;}return $out;
        case 'patients.import':permit($u,$action);$rows=$args['rows']??null;if(!is_array($rows)||count($rows)>5000)reject();$count=0;foreach($rows as $p){if(!empty($p['sessions'])||!empty($p['payments']))reject('استيراد Excel للبيانات الأساسية فقط؛ استخدم أداة النقل للتاريخ المالي.');$file=(string)($p['id']??'');if(!trim($file))reject('رقم ملف تاريخي فارغ.');if($this->db->one('SELECT id FROM dc_patients WHERE file_no=?',[$file]))reject('رقم ملف مكرر؛ لن نستبدل بياناته.',409);$this->store->importProfile($p);$count++;}return $count;
        case 'backup.restore':permit($u,$action);require_once __DIR__.'/importer.php';return (new Importer($this->db,$this->config))->import($args['value']);
        default:reject('العملية غير متاحة في هذا المسار.',404);
        }
    }

    /** Saves a campaign and its recipients; recorded states are never reset by a later save. */
    private function saveCampaign(array $u,mixed $value):string {
        $clean=validateCampaignValue($value);
        $requested=(is_array($value)&&isset($value['id'])&&(string)$value['id']!=='')?id((string)$value['id']):null;
        $existing=$requested?$this->db->one('SELECT * FROM dc_campaigns WHERE id=?',[$requested]):null;
        if($requested&&(!$existing||!empty($existing['archived'])))reject('الحملة غير موجودة.',404);
        $campaignId=$requested??uuid();
        $prior=$existing?decode($existing['payload']):[];
        $createdAt=$prior['createdAt']??now();$createdBy=$prior['createdBy']??$u['id'];
        $stored=[];foreach($this->db->q('SELECT phone,status,recorded_at,recorded_by FROM dc_campaign_recipients WHERE campaign_id=?',[$campaignId])->fetchAll() as $row)$stored[$row['phone']]=$row;
        $recipients=[];
        foreach($clean['recipients'] as $recipient){
            $status=$recipient['status'];$recordedAt=null;$recordedBy=null;
            if($status==='pending'&&isset($stored[$recipient['phone']])&&$stored[$recipient['phone']]['status']!=='pending'){
                $status=$stored[$recipient['phone']]['status'];$recordedAt=$stored[$recipient['phone']]['recorded_at'];$recordedBy=$stored[$recipient['phone']]['recorded_by'];
            }elseif($status!=='pending'){$recordedAt=now();$recordedBy=$u['id'];}
            $recipients[]=['phone'=>$recipient['phone'],'name'=>$recipient['name'],'source'=>$recipient['source'],'fileNo'=>$recipient['fileNo'],'patientIds'=>$recipient['patientIds'],'status'=>$status,'recordedAt'=>$recordedAt,'recordedBy'=>$recordedBy,'imageRef'=>$status==='pending'?null:($imageUrl?:null)];
        }
        $previousImage=$prior['imageUrl']??'';
        $imageUrl=$clean['imageUrl'];
        if(is_string($clean['image'])&&$clean['image']!==''){
            [$mime,$b64]=explode(':',$clean['image'],2);
            $imageUrl=$this->campaignImage($campaignId,$mime,$b64);
            if($previousImage!==''&&$previousImage!==$imageUrl)$this->dropCampaignImage($previousImage);
        }
        $payload=['id'=>$campaignId,'name'=>$clean['name'],'type'=>$clean['type'],'message'=>$clean['message'],'link'=>$clean['link'],'imageUrl'=>$imageUrl,'createdAt'=>$createdAt,'createdBy'=>$createdBy,'status'=>$clean['status'],'audience'=>$clean['audience']];
        if($existing)$this->db->q('UPDATE dc_campaigns SET name=?,status=?,payload=?,revision=revision+1 WHERE id=?',[$clean['name'],$clean['status'],json($payload),$campaignId]);
        else $this->db->q('INSERT INTO dc_campaigns(id,name,status,created_at,payload) VALUES (?,?,?,?,?)',[$campaignId,$clean['name'],$clean['status'],$createdAt,json($payload)]);
        $keep=array_column($recipients,'phone');
        foreach($stored as $phone=>$row)if(!in_array($phone,$keep,true))$this->db->q('DELETE FROM dc_campaign_recipients WHERE campaign_id=? AND phone=?',[$campaignId,$phone]);
        foreach($recipients as $recipient)$this->db->q('INSERT INTO dc_campaign_recipients(campaign_id,phone,name,name_order,source,file_no,patient_ids,status,recorded_at,recorded_by,image_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),name_order=VALUES(name_order),source=VALUES(source),file_no=VALUES(file_no),patient_ids=VALUES(patient_ids),status=VALUES(status),recorded_at=VALUES(recorded_at),recorded_by=VALUES(recorded_by),image_ref=VALUES(image_ref)',[$campaignId,$recipient['phone'],$recipient['name'],$recipient['name'],$recipient['source'],$recipient['fileNo'],json($recipient['patientIds']),$recipient['status'],$recipient['recordedAt'],$recipient['recordedBy'],$recipient['imageRef']]);
        foreach($recipients as $recipient)if($recipient['status']==='optedOut')$this->recordCampaignOptOut($recipient['phone']);
        return $campaignId;
    }

    /** Records one recipient outcome; an opt-out also stops every future campaign for that number. */
    private function campaignRecipientStatus(array $u,array $args):void {
        $campaignId=id((string)($args['id']??''));
        $campaign=$this->db->one('SELECT * FROM dc_campaigns WHERE id=?',[$campaignId]);
        if(!$campaign||!empty($campaign['archived']))reject('الحملة غير موجودة.',404);
        $phone=phone((string)($args['phone']??''));
        if($phone==='')reject('رقم المستلم غير صالح.');
        $status=(string)($args['status']??'');
        if(!in_array($status,campaignRecipientStatuses(),true))reject('حالة المستلم غير معروفة.');
        if(!$this->db->one('SELECT phone FROM dc_campaign_recipients WHERE campaign_id=? AND phone=?',[$campaignId,$phone]))reject('المستلم غير موجود في هذه الحملة.',404);
        $at=now();
        $campaignImage=(decode($campaign['payload'])['imageUrl']??'');
        $this->db->q('UPDATE dc_campaign_recipients SET status=?,recorded_at=?,recorded_by=?,image_ref=? WHERE campaign_id=? AND phone=?',[$status,$at,$u['id'],$status==='pending'?null:($campaignImage?:null),$campaignId,$phone]);
        $this->db->q('UPDATE dc_campaigns SET revision=revision+1 WHERE id=?',[$campaignId]);
        if($status==='optedOut')$this->recordCampaignOptOut($phone);
    }

    private function recordCampaignOptOut(string $phone):void {
        $settings=$this->settings();$whatsapp=$settings['whatsappSettings']??null;
        if(!is_array($whatsapp))return;
        $whatsapp['campaignConsent']=$whatsapp['campaignConsent']??[];
        $whatsapp['campaignConsent'][$phone]='declined';
        $whatsapp['messageOptOut']=$whatsapp['messageOptOut']??[];
        $whatsapp['messageOptOut'][$phone]=true;
        $settings['whatsappSettings']=$whatsapp;$this->db->set('settings',$settings);
    }

    /** Stores one campaign image (max 2 MB, same limit as the logo) and returns its reference. */
    private function campaignImage(string $campaignId,string $mime,string $base64):string {
        $bytes=base64_decode($base64,true);
        if($bytes===false||strlen($bytes)>2097152)reject('صورة الحملة أكبر من ٢ ميجابايت.');
        $info=@getimagesizefromstring($bytes);
        if(!$info||!in_array($info['mime'],['image/png','image/jpeg','image/webp'],true)||$info['mime']!=='image/'.$mime||$info[0]*$info[1]>16000000)reject('ملف صورة الحملة غير صالح.');
        $key=uuid();
        $this->db->q('INSERT INTO dc_files(id,owner_kind,owner_id,mime,byte_length,sha256,content) VALUES (?,?,?,?,?,?,?)',[$key,'campaign',$campaignId,$info['mime'],strlen($bytes),hash('sha256',$bytes),$bytes]);
        return 'api/index.php?action=file&id='.$key;
    }
    private function dropCampaignImage(string $reference):void {
        if(!preg_match('/^api\/index\.php\?action=file&id=([A-Za-z0-9_\-:.]+)$/D',$reference,$match))return;
        $this->db->q("DELETE FROM dc_files WHERE id=? AND owner_kind='campaign'",[$match[1]]);
    }

    public function image(?string $value,string $kind,string $owner):?string {
        if($value===null||$value==='')return null;
        if(preg_match('/^api\/index\.php\?action=file&id=([A-Za-z0-9_\-:.]{1,128})$/D',$value,$match)){if(!$this->db->one('SELECT id FROM dc_files WHERE id=? AND owner_kind=? AND owner_id=?',[$match[1],$kind,$owner]))reject('مرجع صورة لا يخص هذا السجل.');return $value;}
        if(!preg_match('#^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$#D',$value,$m))reject('الصورة يجب أن تكون PNG أو JPEG أو WebP.');$bytes=base64_decode($m[2],true);if($bytes===false||strlen($bytes)>($kind==='logo'?($this->config['max_logo_bytes']??2097152):$this->config['max_upload_bytes']))reject('الصورة تتجاوز الحد المسموح.');$info=@getimagesizefromstring($bytes);if(!$info||!in_array($info['mime'],['image/png','image/jpeg','image/webp'],true)||$info[0]*$info[1]>16000000||$info['mime']!=='image/'.$m[1])reject('ملف الصورة غير صالح.');$key=uuid();$this->db->q('INSERT INTO dc_files(id,owner_kind,owner_id,mime,byte_length,sha256,content) VALUES (?,?,?,?,?,?,?)',[$key,$kind,$owner,$info['mime'],strlen($bytes),hash('sha256',$bytes),$bytes]);return 'api/index.php?action=file&id='.$key;
    }
    private function walkinAttendance(string $file,array $visit):void {
        $p=$this->store->patient($file);$profile=$this->store->profile($p);$key=uuid();$date=date('Y-m-d');$time=date('H:i');$start=(int)date('H')*60+(int)date('i');$v=['id'=>$key,'patientId'=>$file,'fileNo'=>!empty($profile['withoutFile'])?'':$file,'withoutFile'=>!empty($profile['withoutFile']),'patientName'=>$profile['name'],'mobile'=>$profile['mobile'],'date'=>$date,'time'=>$time,'durationMinutes'=>min(30,1440-$start),'isWalkIn'=>true,'isFollowUp'=>($visit['visitStatus']??'')==='follow_up','status'=>'attended','note'=>text($visit['chiefComplaint']??'زيارة بدون موعد')];$this->db->q('INSERT INTO dc_appointments(id,patient_id,appointment_date,start_minute,duration_minutes,status,payload) VALUES (?,?,?,?,?,?,?)',[$key,$p['id'],$date,$start,$v['durationMinutes'],'attended',json($v)]);
    }
    private function completeTreatment(array $u,array $args):void {
        $p=$this->store->patient((string)($args['patientId']??''));$row=$this->existing('dc_visits',id($args['sessionId']??''));
        if($row['patient_id']!==$p['id'])reject('الجلسة لا تخص المريض.');
        $closed=$args['completed']??null;if(!is_bool($closed))reject('حالة العلاج غير صالحة.');
        $s=decode($row['payload']);$case=$this->db->one('SELECT * FROM dc_lab_cases WHERE visit_id=?',[$row['id']]);
        if($case){$c=decode($case['payload']);if($closed&&!in_array($c['status']??'',['delivered','completed'],true))reject('سجّل تسليم التركيبة أولًا، ثم أكّد إنهاء علاج المريض.');$c['status']=$closed?'completed':'delivered';if($closed)$c['treatmentCompletedAt']=now();else unset($c['treatmentCompletedAt']);$this->payload('dc_lab_cases',$case['id'],$c);}
        if($closed){$s['treatmentCompletedAt']=now();$s['treatmentCompletedBy']=$u['id'];$s['visitStatus']='completed';}
        else{unset($s['treatmentCompletedAt'],$s['treatmentCompletedBy']);$s['visitStatus']='follow_up';}
        $this->payload('dc_visits',$row['id'],$s);
    }
    private function prescription(array $u,array $args):string {
        $p=$this->store->patient((string)($args['patientId']??''));$v=$args['value']??[];$items=$v['items']??[];
        if(!is_array($items)||!count($items)||count($items)>64)reject('أضف دواءً واحدًا على الأقل، بحد أقصى٦٤.');
        $safe=[];foreach($items as $item){$name=text($item['drugName']??'',200);if(!$name)reject('اسم الدواء مطلوب.');$safe[]=['id'=>uuid(),'drugName'=>$name,'dosage'=>text($item['dosage']??'',500),'duration'=>text($item['duration']??'',200)];}
        $sessionId=$v['sessionId']??null;if($sessionId!==null){$session=$this->existing('dc_visits',id($sessionId));if($session['patient_id']!==$p['id'])reject('الروشتة مرتبطة بجلسة مريض آخر.');}
        $header=validatePrescriptionHeader($v['header']??[]);$design=validatePrescriptionDesign($v['design']??defaultPrescriptionDesign());
        $profile=decode($p['payload']);$history=$profile['prescriptions']??[];if(count($history)>=1000)reject('بلغ سجل الروشتات حد الأمان لهذا الملف؛ راجع الدعم دون حذف السجل.');
        $key=uuid();$rx=['id'=>$key,'date'=>day($v['date']??''),'createdAt'=>now(),'recordedBy'=>$u['id'],'sessionId'=>$sessionId,'diagnosis'=>text($v['diagnosis']??''),'items'=>$safe,'instructions'=>text($v['instructions']??''),'header'=>$header,'design'=>$design];
        array_unshift($history,$rx);$profile['prescriptions']=$history;$this->db->q('UPDATE dc_patients SET payload=?,revision=revision+1 WHERE id=?',[json($profile),$p['id']]);return $key;
    }
    private function progress(array $actor,array $incoming):void {
        $row=$this->existing('dc_lab_cases',id($incoming['id']));$v=decode($row['payload']);$status=$incoming['status']??$v['status'];if(!in_array($status,['pending','ready','delivered','delayed','completed'],true))reject('حالة معمل غير صالحة.');
        if($status!==($v['status']??'')&&($status==='completed'||($v['status']??'')==='completed'))reject('إنهاء العلاج أو إعادة فتح المتابعة يتم من جلسة المريض المرتبطة.');
        if(array_key_exists('linkedSessionId',$incoming)&&($incoming['linkedSessionId']??null)!==($v['linkedSessionId']??null)){permit($actor,'lab.legacy');if(!empty($v['creationFingerprint'])||empty($incoming['linkedSessionId']))reject('لا تفصل ربط تركيبة مالية محفوظة.');$visit=$this->existing('dc_visits',id($incoming['linkedSessionId']));if($visit['patient_id']!==$row['patient_id']||$this->db->one('SELECT id FROM dc_lab_cases WHERE visit_id=? AND id<>?',[$visit['id'],$row['id']]))reject('الجلسة لا تخص نفس الملف أو مرتبطة بحالة أخرى.');$v['linkedSessionId']=$visit['id'];$this->db->q('UPDATE dc_lab_cases SET visit_id=? WHERE id=?',[$visit['id'],$row['id']]);}
        $v['status']=$status;$v['note']=text($incoming['note']??$v['note']??'');if(!empty($incoming['deliveryExpectedDate']))$v['deliveryExpectedDate']=day($incoming['deliveryExpectedDate']);$this->payload('dc_lab_cases',$row['id'],$v);
    }
    private function legacyLab(array $v,array $actor):void {
        if(isset($v['id'])){$row=$this->existing('dc_lab_cases',id($v['id']));$old=decode($row['payload']);if(($v['linkedSessionId']??null)!==($old['linkedSessionId']??null))reject('لا تغيّر ربط حالة لها حساب محفوظ.');$this->progress($actor,$v);return;}
        $p=$this->store->patient((string)($v['patientId']??''));$visit=$this->existing('dc_visits',id($v['linkedSessionId']??''));$s=decode($visit['payload']);if($visit['patient_id']!==$p['id']||empty($s['prosthetic']))reject('اختر جلسة تركيبة محفوظة تخص نفس الملف.');if($this->db->one('SELECT id FROM dc_lab_cases WHERE visit_id=?',[$visit['id']]))reject('الجلسة مرتبطة بحالة معمل بالفعل.',409);
        $lab=$this->existing('dc_labs',id($v['labId']??''));$l=decode($lab['payload']);$cost=null;foreach($l['services']??[] as $r)if($r['id']===($v['labServiceId']??''))$cost=$r;if(!$cost)reject('اختر خامة معمل موجودة.');$units=$s['prosthetic']['units'];$total=money($cost['price'])*(($cost['billingBasis']??'per-unit')==='per-case'?1:$units);$key=uuid();$v=array_merge($v,['id'=>$key,'patientId'=>$p['file_no'],'fileNo'=>$p['file_no'],'patientName'=>$this->store->profile($p)['name'],'labName'=>$l['name'],'units'=>$units,'labTotal'=>$total/100,'labPaid'=>0,'paymentsLog'=>[]]);$this->db->q('INSERT INTO dc_lab_cases(id,patient_id,visit_id,lab_id,total_cost_cents,payload) VALUES (?,?,?,?,?,?)',[$key,$p['id'],$visit['id'],$lab['id'],$total,json($v)]);
    }
    private function expensePayment(string $id,int $amount,string $date,string $note,array $actor):void {
        $row=$this->existing('dc_expenses',$id);$remaining=(int)$row['total_cents']-(int)$row['paid_cents'];if($amount<=0||$amount>$remaining)reject('راجع الدفعة؛ لا تتجاوز باقي الفاتورة.',409);$receipt=['id'=>uuid(),'amount'=>$amount/100,'date'=>$date,'note'=>$note,'createdAt'=>now(),'recordedBy'=>$actor['id'],'paymentMethod'=>'cash'];$this->db->q('INSERT INTO dc_expense_payments(id,expense_id,amount_cents,paid_date,payload) VALUES (?,?,?,?,?)',[$receipt['id'],$id,$amount,$date,json($receipt)]);$v=decode($row['payload']);$paid=(int)$row['paid_cents']+$amount;$v['paidAmount']=$paid/100;$v['remainingAmount']=((int)$row['total_cents']-$paid)/100;$v['paymentsLog'][]=$receipt;$this->db->q('UPDATE dc_expenses SET paid_cents=?,payload=? WHERE id=?',[$paid,json($v),$id]);
    }
    private function expense(array $v,array $actor):void {
        $key=isset($v['id'])?id($v['id']):uuid();$old=isset($v['id'])?$this->existing('dc_expenses',$key):null;$prior=$old?decode($old['payload']):[];$v=array_merge($prior,$v);$total=money($v['amount']??null);$paid=money($v['paidAmount']??0);if($paid>$total)reject('المدفوع أكبر من المصروف.');
        if($old&&($old['paid_cents']!=(string)$paid||isset($v['items'])&&json($v['items'])!==json($prior['items']??[])))reject('الأصناف والمدفوعات التاريخية ثابتة؛ لا تستبدلها من تعديل البيانات الأساسية.');
        if($old){$v['paymentsLog']=$prior['paymentsLog']??[];$v['legacyOpeningPaid']=$prior['legacyOpeningPaid']??0;if((!empty($prior['items'])||(int)$old['paid_cents']>0)&&$total!==(int)$old['total_cents'])reject('إجمالي فاتورة مرتبطة بأصناف أو دفعات ثابت في تعديل البيانات الأساسية.');if(!empty($prior['items'])&&($v['category']??'')!==$prior['category'])reject('لا تغيّر تصنيف فاتورة مرتبطة بالمخزون.');}
        else {if(!is_array($v['items']??[])||count($v['items']??[])>500)reject('أصناف غير صالحة.');$v['items']=$v['items']??[];foreach($v['items'] as &$item){$item['id']=isset($item['id'])?id($item['id']):uuid();}unset($item);if(!empty($v['items'])){$costs=inventoryCosts($v['items'],$total);foreach($v['items'] as $index=>&$item)$item['inventoryCost']=$costs[$index]/100;unset($item);}}
        $v['id']=$key;$v['date']=day($v['date']??'');$v['title']=text($v['title']??'',191);if(!$v['title']||!in_array($v['category']??'',['supplies','fixed','maintenance','other'],true))reject('بيانات المصروف غير صالحة.');$v['paidAmount']=$paid/100;$v['remainingAmount']=($total-$paid)/100;
        if(isset($v['invoiceImageUrl']))$v['invoiceImageUrl']=$this->image($v['invoiceImageUrl'],'invoice',$key);
        if($old){if($total<(int)$old['paid_cents'])reject('المبلغ أقل من المدفوع.');$this->db->q('UPDATE dc_expenses SET expense_date=?,category=?,total_cents=?,payload=? WHERE id=?',[$v['date'],$v['category'],$total,json($v),$key]);return;}
        $v['paymentsLog']=[];$v['legacyOpeningPaid']=0;$v['paidAmount']=0;$v['remainingAmount']=$total/100;$this->db->q('INSERT INTO dc_expenses(id,expense_date,category,total_cents,paid_cents,payload) VALUES (?,?,?,?,?,?)',[$key,$v['date'],$v['category'],$total,0,json($v)]);if($paid)$this->expensePayment($key,$paid,isset($v['paidDate'])?day($v['paidDate']):$v['date'],'دفعة عند تسجيل المصروف',$actor);
        foreach($v['items']??[] as $i){$quantity=$i['quantity']??0;$cost=money($i['inventoryCost']??$i['total']??null);if(!is_numeric($quantity)||$quantity<=0||$quantity>1000000||abs($quantity*1000-round($quantity*1000))>0.0001)reject('كمية صنف غير صالحة.');$material=materialKey(text($i['itemName']??'',191),text($i['unit']??'قطعة',64));$this->db->q('INSERT INTO dc_expense_items(id,expense_id,material_key,quantity_milli,total_cents,payload) VALUES (?,?,?,?,?,?)',[isset($i['id'])?id($i['id']):uuid(),$key,$material,(int)round($quantity*1000),$cost,json($i)]);}
    }
    private function usage(array $v):void {
        $material=text($v['materialKey']??'',500);$parts=explode('|',$material,2);$key=materialKey($parts[0],$parts[1]??'');$quantity=$v['quantity']??0;if(!is_numeric($quantity)||$quantity<=0||round($quantity*1000)!=$quantity*1000)reject('كمية الاستهلاك غير صالحة.');$milli=(int)round($quantity*1000);
        $buy=$this->db->one('SELECT COALESCE(SUM(quantity_milli),0) AS qty,COALESCE(SUM(total_cents),0) AS cost FROM dc_expense_items WHERE material_key=?',[$key]);$used=$this->db->one('SELECT COALESCE(SUM(quantity_milli),0) AS qty FROM dc_material_usages WHERE material_key=? AND archived=0',[$key]);if($milli>(int)$buy['qty']-(int)$used['qty'])reject('الكمية تتجاوز المخزون المتاح.',409);[$cost,$remainder]=ratio((int)$buy['cost'],$milli,(int)$buy['qty']);if($remainder*2>=(int)$buy['qty'])$cost++;$v['costTotal']=$cost/100;$v['id']=uuid();$v['unitCostAtUse']=((int)$buy['cost']/(int)$buy['qty']*1000)/100;$v['date']=day($v['date']??'');if(!in_array($v['kind']??'',['used','waste'],true))reject();$this->db->q('INSERT INTO dc_material_usages(id,material_key,usage_date,quantity_milli,cost_cents,payload) VALUES (?,?,?,?,?,?)',[$v['id'],$key,$v['date'],$milli,$cost,json($v)]);
    }
    private function userSave(array $actor,array $args):void {
        $v=$args['value'];$key=isset($args['id'])?id($args['id']):uuid();$old=isset($args['id'])?$this->db->one('SELECT * FROM dc_users WHERE id=?',[$key]):null;if(isset($args['id'])&&!$old)reject('الحساب غير موجود.',404);$role=$v['role']??'';if(!in_array($role,['doctor','admin','secretary'],true))reject('نوع حساب غير صالح.');if($key===$actor['id']&&($role!==$actor['role']||($v['isActive']??true)!==true))reject('لا توقف حسابك الحالي أو تقلل صلاحياته.');$username=text($v['username']??'',191);$name=text($v['name']??'',191);if(!$name||!$username)reject('الاسم واسم الدخول مطلوبان.');if($this->db->one('SELECT id FROM dc_users WHERE username=? AND id<>?',[$username,$key]))reject('اسم الدخول مستخدم بالفعل.',409);$password=$v['newPassword']??'';if(!is_string($password)||(!$old&&$password===''))reject('اكتب كلمة سر جديدة.');$hash=$password!==''?passwordHash($password):$old['password_hash'];
        $p=['id'=>$key,'name'=>$name,'username'=>$username,'role'=>$role,'permissions'=>$v['permissions']??[],'isActive'=>($v['isActive']??true)===true,'email'=>text($v['email']??'',191),'phone'=>text($v['phone']??'',40),'accessSchedule'=>$v['accessSchedule']??null];
        if(!is_array($p['permissions']))reject('صلاحيات غير صالحة.');$allowed=['patientView','patientEdit','deletePatients','patientFinance','appointments','lab','labProfit','summary','controlPanel','registerPayment','viewRemainingBalance','viewTodayCollections','editPayment','deletePayment','viewExpenses','viewProfits','managePrices','financialReports'];foreach($p['permissions'] as $permission=>$enabled)if(!in_array($permission,$allowed,true)||!is_bool($enabled))reject('صلاحية غير صالحة.');
        if($role==='secretary'){$perms=$p['permissions'];if(($perms['patientEdit']??false)&&!($perms['patientView']??false))reject('تعديل الملفات يحتاج صلاحية عرضها.');if(($perms['registerPayment']??false)&&(!($perms['patientView']??false)||!($perms['patientFinance']??false)))reject('تسجيل الدفعات يحتاج عرض الملف وحساباته.');if(($perms['summary']??false)&&(!($perms['patientView']??false)||!($perms['patientFinance']??false)||!($perms['labProfit']??false)||!($perms['viewExpenses']??false)))reject('الملخص الكامل يحتاج صلاحيات موارده المالية، حتى لا يعرض أرقامًا جزئية.');}
        if($p['accessSchedule']&&($p['accessSchedule']['enabled']??false)){$s=$p['accessSchedule'];if(!is_array($s['days']??null)||!count($s['days'])||count(array_filter($s['days'],fn($n)=>!is_int($n)||$n<0||$n>6))||!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D',$s['startTime']??'')||!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D',$s['endTime']??'')||$s['startTime']===$s['endTime'])reject('جدول عمل غير صالح.');try{new \DateTimeZone($s['timezone']??'Africa/Cairo');}catch(\Throwable){reject('منطقة زمنية غير صالحة.');}}
        unset($p['password']);$version=$old?(int)$old['credential_version']+1:1;
        if($old){$this->db->q('UPDATE dc_users SET username=?,email=?,password_hash=?,profile_json=?,credential_version=?,is_active=? WHERE id=?',[$username,$p['email']?:null,$hash,json($p),$version,(int)$p['isActive'],$key]);$this->db->q('DELETE FROM dc_sessions WHERE user_id=?',[$key]);}
        else $this->db->q('INSERT INTO dc_users(id,username,email,password_hash,profile_json,credential_version,is_active,created_at) VALUES (?,?,?,?,?,?,?,?)',[$key,$username,$p['email']?:null,$hash,json($p),$version,(int)$p['isActive'],now()]);
    }
}
