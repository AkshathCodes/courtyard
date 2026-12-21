# Maintenance and local services

GET /api/help returns array [{id,title,category,description,status,location,created_at,updated_at,assigned_to (staff name or null),rating,escalated,urgent,escalation_level,next_escalation_at,has_photo}] for the resident's unit or staff/admin site-wide. Ticket text remains private to that scope.

GET /api/help/:id same with comments:[{name,body,created_at,has_photo,id}], photo (image data URL or null), each comment includes photo too.

POST /api/help {title,category,description,location,photo?,urgent?} (category free text, image JPEG/PNG/WebP data URL up to 1 MB, five attachments per ticket; urgent is optional boolean).

GET /api/help/policies is staff/admin and returns [{category,hours:[integer,...]}]. Admin POST /api/help/policies {category,hours:[1,4,24]} configures one to three increasing hour thresholds since creation or reopen. Default thresholds are 48, 96 and 168 hours. Urgent tickets use half of each threshold. next_escalation_at is null after resolution or the final escalation level.

POST /api/help/:id/comment {body,photo?}.

POST /api/help/:id/status {status} staff/admin assign to self via 'in_progress', mark 'resolved', resident 'closed' or reopen 'open'.

POST /api/help/:id/rating {rating} integer 1-5 after resolution.

GET /api/services returns {providers:[{id,name,category,phone}],orders:[{id,provider_id,name,details,scheduled_at,status}]}.

POST /api/services {provider_id,details,scheduled_at} ISO future.

POST /api/services/:id/status {status} staff/admin 'confirmed'/'completed', resident 'cancelled'. Admin POST /api/providers {name,category,phone}. All writes return {id} or updated record. Facility QR opens #help?location=URLencodedName so prefill new ticket.
