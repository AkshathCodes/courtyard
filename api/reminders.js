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
  await db.query(`WITH due AS (
      SELECT t.id FROM help_tickets t LEFT JOIN help_policies p ON p.site_id=t.site_id AND p.category=t.category
      WHERE t.status IN ('open','in_progress') AND t.escalation_level<3
        AND COALESCE(t.reopened_at,t.created_at)+
          (COALESCE(p.hours,ARRAY[48,96,168]))[t.escalation_level+1]
          * CASE WHEN t.urgent THEN 0.5 ELSE 1 END * interval '1 hour'<=now()
      ORDER BY t.created_at LIMIT 100 FOR UPDATE OF t SKIP LOCKED
    ), escalated AS (
      UPDATE help_tickets t SET escalation_level=t.escalation_level+1,escalated=true,updated_at=now()
      FROM due WHERE t.id=due.id RETURNING t.site_id,t.unit_id,t.escalation_level
    ) INSERT INTO alerts(site_id,unit_id,message,page)
      SELECT site_id,unit_id,'A maintenance request reached escalation level '||escalation_level,'help' FROM escalated`);
}
