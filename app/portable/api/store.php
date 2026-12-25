<?php
declare(strict_types=1);
namespace Clinic;

final class Store {
    public function __construct(public DB $db) {}
    public function rows(string $table):array {$where=in_array($table,['dc_contacts','dc_labs','dc_expenses','dc_material_usages'],true)?' WHERE archived=0':'';return array_map(fn($r)=>decode($r['payload']),$this->db->q('SELECT payload FROM '.$this->table($table).$where)->fetchAll());}
    private function table(string $value):string {if(!in_array($value,['dc_patients','dc_visits','dc_receipts','dc_contacts','dc_appointments','dc_labs','dc_lab_cases','dc_expenses','dc_material_usages'],true))reject();return $value;}
    public function patient(string $file):array {$r=$this->db->one('SELECT * FROM dc_patients WHERE (file_no=? OR id=?) AND archived=0',[$file,$file]);if(!$r)reject('ملف المريض غير موجود.',404);return $r;}
    public function profile(array $p):array {$d=decode($p['payload']);$d['id']=$p['file_no'];return $d;}
    public function nextFileNo():string {
        $last=(int)$this->db->get('lastFileNo',0);
        foreach($this->db->q('SELECT file_no FROM dc_patients')->fetchAll() as $existing){$n=digits($existing['file_no']);if(ctype_digit($n)&&strlen(ltrim($n,'0'))<=10)$last=max($last,(int)$n);}
        if($last<0||$last>=2000000000)reject('عداد الملفات غير صالح أو بلغ الحد؛ راجعه قبل الإنشاء.');
        return (string)($last+1);
    }
    /** A billing/clinical identity, NOT a numbered paper file. Reuse the existing
     * relational ledger without consuming lastFileNo. The opaque key is never
     * presented as a file number or included in the numbered-file directory. */
    public function unfiledProfile(array $input):string {
        $name=text($input['name']??'',200);$raw=text($input['mobile']??'',60);$phone=phone($raw);$age=$input['age']??null;
        if(!$name||!$phone||($age!==null&&(!is_int($age)||$age<0||$age>120)))reject('راجع الاسم والموبايل للزيارة بدون ملف.');
        foreach($this->db->q('SELECT payload FROM dc_patients WHERE phone=? AND archived=0',[$phone])->fetchAll() as $same)if(empty(decode($same['payload'])['withoutFile'])&&($input['confirmExistingFile']??false)!==true)reject('هذا الهاتف له ملف بالفعل؛ استخدم الملف أو أكّد تسجيل زيارة مستقلة دون دمج.',409);
        $contact=$this->db->one('SELECT id FROM dc_contacts WHERE phone=? AND archived=0 ORDER BY id LIMIT 1',[$phone]);$contactId=$contact['id']??uuid();
        if(!$contact){$c=['id'=>$contactId,'name'=>$name,'mobile'=>$raw,'notes'=>'','createdAt'=>now()];$this->db->q('INSERT INTO dc_contacts(id,name,phone,payload) VALUES (?,?,?,?)',[$contactId,$name,$phone,json($c)]);}
        $recordId=uuid();$key='unfiled:'.$recordId;$profile=['id'=>$key,'withoutFile'=>true,'contactId'=>$contactId,'name'=>$name,'mobile'=>$raw,'age'=>$age,'gender'=>text($input['gender']??'',16),'firstVisit'=>date('Y-m-d'),'notes'=>'','allergy'=>''];
        $this->db->q('INSERT INTO dc_patients(id,file_no,name,phone,payload) VALUES (?,?,?,?,?)',[$recordId,$key,$name,$phone,json($profile)]);return $key;
    }
    public function fullPatients():array {
        $profiles=$this->db->q('SELECT * FROM dc_patients WHERE archived=0 ORDER BY file_no')->fetchAll();$visits=$this->db->q('SELECT * FROM dc_visits WHERE archived=0 ORDER BY visit_date DESC,id')->fetchAll();$receipts=$this->db->q('SELECT * FROM dc_receipts ORDER BY paid_date,id')->fetchAll();
        $byPatient=[];$byVisit=[];$general=[];foreach($visits as $v)$byPatient[$v['patient_id']][]=$v;foreach($receipts as $r){if($r['visit_id']===null)$general[$r['patient_id']][]=$r;else $byVisit[$r['visit_id']][]=$r;}
        $result=[];foreach($profiles as $p){$d=$this->profile($p);$d['sessions']=[];$d['payments']=[];
            foreach($byPatient[$p['id']]??[] as $v){$s=decode($v['payload']);$s['id']=$v['id'];$s['amount']=$s['amount']??(int)$v['total_cents']/100;$s['paymentsLog']=[];$paid=(int)$v['historical_paid_cents'];$s['legacyOpeningPaid']=$paid/100;
                foreach($byVisit[$v['id']]??[] as $r){$payment=decode($r['payload']);$payment['id']=$r['id'];if(empty($payment['voidedAt']))$payment['amount']=(int)$r['amount_cents']/100;$payment['date']=$r['paid_date'];$s['paymentsLog'][]=$payment;$paid+=(int)$r['amount_cents'];}
                $s['paid']=$paid/100;$s['remain']=((int)$v['total_cents']-$paid)/100;$d['sessions'][]=$s;
            }
            foreach($general[$p['id']]??[] as $r){$payment=decode($r['payload']);$payment['id']=$r['id'];if(empty($payment['voidedAt']))$payment['amount']=(int)$r['amount_cents']/100;$payment['date']=$r['paid_date'];$d['payments'][]=$payment;}
            $result[]=$d;
        }return $result;
    }
    /**
     * Campaigns stay out of the way of older installations: before the first
     * campaign is saved the tables do not exist yet, and the list is simply empty.
     */
    private function campaignRows():array {
        try{$rows=$this->db->q('SELECT * FROM dc_campaigns WHERE archived=0 ORDER BY created_at DESC,id DESC LIMIT 100')->fetchAll();}
        catch(\Throwable){return [];}
        if(!$rows)return [];
        $ids=array_column($rows,'id');$byCampaign=[];
        try{
            $placeholders=implode(',',array_fill(0,count($ids),'?'));
            foreach($this->db->q('SELECT * FROM dc_campaign_recipients WHERE campaign_id IN ('.$placeholders.') ORDER BY name_order,phone',$ids)->fetchAll() as $recipient)$byCampaign[$recipient['campaign_id']][]=['phone'=>$recipient['phone'],'name'=>$recipient['name'],'source'=>$recipient['source'],'fileNo'=>$recipient['file_no'],'patientIds'=>decode($recipient['patient_ids']??'[]'),'status'=>$recipient['status'],'recordedAt'=>$recipient['recorded_at'],'recordedBy'=>$recipient['recorded_by'],'imageRef'=>$recipient['image_ref']??null];
        }catch(\Throwable){}
        $out=[];
        foreach($rows as $row){$payload=decode($row['payload']);$payload['id']=$row['id'];$payload['name']=$row['name'];$payload['status']=$row['status'];$payload['recipients']=$byCampaign[$row['id']]??[];$out[]=$payload;}
        return $out;
    }

    public function snapshot(array $user):array {
        $settings=$this->db->get('settings',[]);$patients=$this->fullPatients();$labs=$this->rows('dc_labs');$cases=$this->rows('dc_lab_cases');$expenses=$this->rows('dc_expenses');$usages=$this->rows('dc_material_usages');$contacts=$this->rows('dc_contacts');$appointments=$this->rows('dc_appointments');
        // Stored names are historical snapshots; contact actions always use the live identity.
        $identities=[];foreach($patients as $person)$identities[$person['id']]=$person;
        foreach($appointments as &$a)if(isset($identities[$a['patientId']??''])){$p=$identities[$a['patientId']];$a['patientName']=$p['name'];$a['mobile']=$p['mobile'];}unset($a);
        foreach($cases as &$c)if(isset($identities[$c['patientId']??'']))$c['patientName']=$identities[$c['patientId']]['name'];unset($c);
        $labNames=[];foreach($labs as $lab)$labNames[$lab['id']]=$lab['name'];foreach($cases as &$c)if(isset($labNames[$c['labId']??'']))$c['labName']=$labNames[$c['labId']];unset($c);
        foreach($cases as &$case)if(!empty($case['linkedSessionId'])){$v=$this->db->one('SELECT total_cents,historical_paid_cents FROM dc_visits WHERE id=?',[$case['linkedSessionId']]);$paid=$this->db->one('SELECT COALESCE(SUM(amount_cents),0) AS n FROM dc_receipts WHERE visit_id=?',[$case['linkedSessionId']]);if(!$v)reject('تركيبة بلا جلسة مرتبطة؛ راجع تقرير النقل.',409);$case['patientTotal']=(int)$v['total_cents']/100;$case['patientPaid']=((int)$paid['n']+(int)$v['historical_paid_cents'])/100;}unset($case);
        $users=array_map(fn($r)=> (new Auth($this->db,['app_url'=>'']))->profile($r),$this->db->q('SELECT * FROM dc_users')->fetchAll());
        $campaigns=$this->campaignRows();
        // No supplier costs, private routing, expense ledgers, user hashes or API keys reach reception clients.
        if(!owner($user)){
            $users=[$user];$perms=$user['permissions']??[];unset($settings['prostheticRouting']);
            if(($perms['lab']??false)!==true){$labs=[];$cases=[];}elseif(($perms['labProfit']??false)!==true){foreach($labs as &$l)$l=array_intersect_key($l,array_flip(['id','name','phone','address','notes']));unset($l);foreach($cases as &$c)$c=array_intersect_key($c,array_flip(['id','labId','labName','patientId','fileNo','patientName','type','subType','units','unitLabel','date','teethIds','status','note','linkedSessionId','deliveryExpectedDate','patientTotal','patientPaid']));unset($c);}
            if(($perms['viewExpenses']??$perms['summary']??false)!==true){$expenses=[];$usages=[];}
            if(($user['permissions']['patientView']??false)!==true){$patients=[];$contacts=[];$campaigns=[];}
            if(($user['permissions']['appointments']??false)!==true)$appointments=[];
            if(($user['permissions']['patientFinance']??false)!==true)foreach($cases as &$c){unset($c['patientTotal'],$c['patientPaid']);}unset($c);
            if(($user['permissions']['patientFinance']??false)!==true)foreach($patients as &$p){$p['payments']=[];foreach($p['sessions'] as &$s)$s=array_intersect_key($s,array_flip(['id','type','date','teethIds','tooth','toothLabel','toothNum','visitNotes','treatmentStage','rootCanalStatus','visitStatus','chiefComplaint','diagnosis','procedurePerformed','prescriptionNotes','doctorName','time','isWalkIn']));unset($s);}unset($p);
        }
        $settings['labs']=$labs;
        if(isset($settings['whatsappSettings'])){unset($settings['whatsappSettings']['apiKey'],$settings['whatsappSettings']['webhookUrl']);$settings['whatsappSettings']['apiKey']='';$settings['whatsappSettings']['webhookUrl']='';}
        return ['schemaVersion'=>1,'revision'=>$this->db->get('revision',0),'user'=>$user,'users'=>$users,'domain'=>['patients'=>$patients,'contacts'=>$contacts,'appointments'=>$appointments,'labCases'=>$cases,'expenses'=>$expenses,'materialUsages'=>$usages,'campaigns'=>$campaigns,'nextFileNo'=>$this->nextFileNo()],'settings'=>$settings];
    }
    public function saveProfile(array $input,?string $original=null):string {
        $name=text($input['name']??'',200);if($name==='')reject('اسم المريض مطلوب.');$rawPhone=text($input['mobile']??'',60);if($rawPhone!==''&&!phone($rawPhone))reject('رقم الهاتف غير صالح.');$age=$input['age']??null;if($age!==null&&(!is_int($age)||$age<0||$age>120))reject('العمر غير صالح.');
        if($original!==null){$row=$this->patient($original);if(!empty(decode($row['payload'])['withoutFile']))reject('هذا سجل زيارة بدون ملف؛ لا يُمنح رقمًا من تعديل بيانات ملف.');$recordId=$row['id'];$file=$row['file_no'];}
        else{$file=$this->nextFileNo();$requested=$input['id']??null;
            if($requested!==null&&(string)$requested!==''){$typed=ltrim(digits(trim((string)$requested)),'0');
                if(!ctype_digit($typed)||$typed===''||strlen($typed)>10||(int)$typed>2000000000)reject('رقم الملف يجب أن يكون رقمًا موجبًا (مثال: 427).');
                if($this->db->one('SELECT id FROM dc_patients WHERE file_no=?',[$typed]))reject('رقم الملف ('.$typed.') مستخدم بالفعل لملف آخر؛ اختر رقمًا غيره.',409);
                $file=$typed;}
            $recordId=uuid();$this->db->set('lastFileNo',max((int)$this->db->get('lastFileNo',0),(int)$file));}
        $prior=$original!==null?decode($row['payload']):[];
        $profile=array_merge($prior,['id'=>$file,'name'=>$name,'mobile'=>$rawPhone,'age'=>$age,'gender'=>text($input['gender']??'',16),'firstVisit'=>array_key_exists('firstVisit',$input)?($input['firstVisit']!==''?day($input['firstVisit']):''):($prior['firstVisit']??date('Y-m-d')),'notes'=>text($input['notes']??''),'allergy'=>text($input['allergy']??'')]);
        if($original!==null)$this->db->q('UPDATE dc_patients SET name=?,phone=?,payload=?,revision=revision+1 WHERE id=?',[$name,phone($rawPhone),json($profile),$recordId]);
        else $this->db->q('INSERT INTO dc_patients(id,file_no,name,phone,payload) VALUES (?,?,?,?,?)',[$recordId,$file,$name,phone($rawPhone),json($profile)]);
        return $file;
    }
    public function backup(array $user):array {
        permit($user,'backup');$s=$this->snapshot($user);$out=array_merge($s['domain'],$s['settings'],$s['settings']['content']??[],$s['settings']['serviceCatalog']??[]);unset($out['content'],$out['serviceCatalog']);$out['users']=$s['users'];$out['format']='clinic-portable-data';$out['schemaVersion']=1;$out['exportedAt']=now();$out['lastFileNo']=$this->db->get('lastFileNo',0);
        $map=[];foreach($this->db->q('SELECT id,file_no FROM dc_patients WHERE archived=0')->fetchAll() as $p)$map[$p['file_no']]=$p['id'];foreach($out['patients'] as &$p)$p['_recordId']=$map[$p['id']];unset($p);
        $out['_files']=array_map(fn($f)=>['id'=>$f['id'],'ownerKind'=>$f['owner_kind'],'ownerId'=>$f['owner_id'],'mime'=>$f['mime'],'base64'=>base64_encode($f['content'])],$this->db->q('SELECT * FROM dc_files')->fetchAll());
        $out['notice']='Clinical/settings/files backup only. User metadata has no password hashes. Use phpMyAdmin SQL backup for complete server recovery.';return $out;
    }
    public function importProfile(array $input,?string $internalId=null):string {
        $file=text((string)($input['id']??''),128);if($file==='')reject('معرّف ملف فارغ في النقل.');$number=digits($file);if(ctype_digit($number)&&(strlen(ltrim($number,'0'))>10||(int)$number>2000000000))reject('رقم الملف يتجاوز الحد.');$recordId=$internalId===null?uuid():id($internalId);$name=text($input['name']??'',200);if(!$name)reject('اسم ملف مفقود.');$p=$input;unset($p['sessions'],$p['payments'],$p['_recordId']);$p['id']=$file;$mobile=text($p['mobile']??'',60);$this->db->q('INSERT INTO dc_patients(id,file_no,name,phone,payload) VALUES (?,?,?,?,?)',[$recordId,$file,$name,phone($mobile),json($p)]);if(ctype_digit($number))$this->db->set('lastFileNo',max((int)$this->db->get('lastFileNo',0),(int)$number));return $recordId;
    }
}
