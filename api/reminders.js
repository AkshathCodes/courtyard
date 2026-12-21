// One delivery per source and audience, even if multiple replicas run the sweep.
export async function reminders(db) {
  await db.query(`INSERT INTO alerts(site_id,unit_id,message,page,source)
    SELECT u.site_id,b.unit_id,'Payment reminder for '||b.period,'bills','bill-'||b.id
    FROM bills b JOIN units u ON u.id=b.unit_id WHERE b.status='due' AND b.due_date<=CURRENT_DATE+3
    ON CONFLICT(source) DO NOTHING`);
  await db.query(`INSERT INTO alerts(site_id,unit_id,message,page,source)
    SELECT site_id,NULL,'Upcoming meeting or event: '||title,'community','event-'||id
    FROM community_events WHERE starts_at>now() AND starts_at<=now()+interval '24 hours'
    ON CONFLICT(source) DO NOTHING`);
  await db.query(`WITH escalated AS (
    UPDATE help_tickets SET escalated=true WHERE status IN ('open','in_progress')
      AND NOT escalated AND created_at<=now()-interval '48 hours' RETURNING *
    ) INSERT INTO alerts(site_id,unit_id,message,page)
      SELECT site_id,unit_id,'Sent to management for review: '||title,'help' FROM escalated`);
}
