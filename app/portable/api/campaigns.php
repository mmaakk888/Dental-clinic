<?php
declare(strict_types=1);
namespace Clinic;

/**
 * Campaign tables are additive: they are created on first campaign write so an
 * existing installation needs no manual schema step, and always outside the
 * write transaction (MySQL commits implicitly on DDL).
 */
function ensureCampaignTables(DB $db): void {
    static $done = false;
    if ($done) return;
    $db->q("CREATE TABLE IF NOT EXISTS dc_campaigns (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(191) NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'draft',
        created_at VARCHAR(30) NOT NULL,
        payload LONGTEXT NOT NULL,
        archived TINYINT NOT NULL DEFAULT 0,
        revision BIGINT NOT NULL DEFAULT 1,
        INDEX idx_campaign_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $db->q("CREATE TABLE IF NOT EXISTS dc_campaign_recipients (
        campaign_id VARCHAR(64) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        name VARCHAR(200) NOT NULL DEFAULT '',
        name_order VARCHAR(200) NOT NULL DEFAULT '',
        source VARCHAR(16) NOT NULL DEFAULT 'patient',
        file_no VARCHAR(32) NOT NULL DEFAULT '',
        patient_ids TEXT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        recorded_at VARCHAR(30) NULL,
        recorded_by VARCHAR(64) NULL,
        image_ref VARCHAR(191) NULL,
        PRIMARY KEY (campaign_id, phone),
        INDEX idx_campaign_recipient_status (campaign_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    try { $db->q('ALTER TABLE dc_campaign_recipients ADD COLUMN image_ref VARCHAR(191) NULL'); } catch (\Throwable $e) { /* column already present */ }
    $done = true;
}

function campaignTypes(): array { return ['followUp', 'recall', 'offer', 'appointmentReminder', 'announcement']; }
function campaignRecipientStatuses(): array { return ['pending', 'sent', 'skipped', 'replied', 'failed', 'optedOut']; }
function campaignStatuses(): array { return ['draft', 'active', 'completed']; }

/** A campaign record as the client sends it, normalised and bounded. */
function validateCampaignValue(mixed $value): array {
    if (!is_array($value)) reject('بيانات الحملة غير صالحة.');
    $name = text($value['name'] ?? '', 191);
    if ($name === '') reject('اسم الحملة مطلوب.');
    $type = (string)($value['type'] ?? '');
    if (!in_array($type, campaignTypes(), true)) reject('نوع الحملة غير معروف.');
    $message = text($value['message'] ?? '', 8000);
    if (trim($message) === '') reject('نص الحملة مطلوب.');
    $link = trim((string)($value['link'] ?? ''));
    if ($link !== '' && (strlen($link) > 500 || !preg_match('#^https?://[^\s]+$#i', $link))) reject('رابط الحملة غير صالح.');
    $status = (string)($value['status'] ?? 'draft');
    if (!in_array($status, campaignStatuses(), true)) reject('حالة الحملة غير معروفة.');
    $audience = $value['audience'] ?? [];
    if (!is_array($audience)) reject('جمهور الحملة غير صالح.');
    $months = $audience['notVisitedMonths'] ?? null;
    if ($months !== null && !in_array($months, [3, 6, 12], true)) reject('مدة الغياب غير مدعومة.');
    $serviceType = text($audience['serviceType'] ?? '', 191);
    $image = $value['image'] ?? null;
    if ($image !== null && $image !== '') {
        if (!is_string($image) || !preg_match('#^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$#D', $image, $m)) reject('صورة الحملة يجب أن تكون PNG أو JPEG أو WebP.');
        $bytes = base64_decode($m[2], true);
        if ($bytes === false || strlen($bytes) > 2097152) reject('صورة الحملة أكبر من ٢ ميجابايت.');
        $image = $bytes === false ? '' : $m[1] . ':' . base64_encode($bytes);
    } elseif (is_string($image)) { $image = ''; }
    $imageUrl = trim((string)($value['imageUrl'] ?? ''));
    if ($imageUrl !== '' && !preg_match('/^api\/index\.php\?action=file&id=([A-Za-z0-9_\-:.]+)$/D', $imageUrl)) reject('مرجع صورة الحملة غير صالح.');
    $recipients = $value['recipients'] ?? [];
    if (!is_array($recipients) || count($recipients) > 2000) reject('قائمة مستلمي الحملة غير صالحة أو أكبر من الحد.');
    $out = [];
    $seen = [];
    foreach ($recipients as $recipient) {
        if (!is_array($recipient)) reject('مستلم حملة غير صالح.');
        $phone = phone((string)($recipient['phone'] ?? ''));
        if ($phone === '' || isset($seen[$phone])) reject('رقم مستلم غير صالح أو مكرر في الحملة.');
        $seen[$phone] = true;
        $recipientStatus = (string)($recipient['status'] ?? 'pending');
        if (!in_array($recipientStatus, campaignRecipientStatuses(), true)) reject('حالة مستلم غير معروفة.');
        $patientIds = $recipient['patientIds'] ?? [];
        if (!is_array($patientIds) || count($patientIds) > 20) reject('ملفات المستلم غير صالحة.');
        foreach ($patientIds as $patientId) id((string)$patientId);
        $out[] = [
            'phone' => $phone,
            'name' => text($recipient['name'] ?? '', 200),
            'source' => in_array(($recipient['source'] ?? ''), ['patient', 'contact'], true) ? $recipient['source'] : 'patient',
            'fileNo' => text((string)($recipient['fileNo'] ?? ''), 32),
            'patientIds' => array_values(array_map(static fn($item) => (string)$item, $patientIds)),
            'status' => $recipientStatus,
        ];
    }
    return ['name' => $name, 'type' => $type, 'message' => $message, 'link' => $link, 'status' => $status, 'image' => $image, 'imageUrl' => $imageUrl,
        'audience' => ['notVisitedMonths' => $months, 'serviceType' => $serviceType], 'recipients' => $out];
}
