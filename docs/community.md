# Community API

All routes require an authenticated resident, admin, guard, or staff member and return JSON. Reads are scoped to the caller's site. Dates are ISO timestamps; created records include integer `id`, `site_id`, and `created_at`.

- `GET /api/community/notices` → array of `{id,title,body,urgent,created_by,created_at}`. `POST` with `{title,body,urgent?}` creates a notice; admin/staff only. Urgent notices notify the site.
- `GET /api/community/events` → array of `{id,title,description,starts_at,location,created_by,rsvp_count,my_rsvp}`. `POST` with `{title,description?,starts_at,location?}` creates an event (admin/staff). `PUT /api/community/events/:id/rsvp` with `{status:"going"|"not_going"}` sets the caller's RSVP.
- `GET /api/community/discussions` → array of `{id,title,body,group_id,created_by,created_at,reply_count}`. `POST` with `{title,body,group_id?}` creates one. `GET /api/community/discussions/:id/replies` → array `{id,body,created_by,created_at}`; `POST` there with `{body}` replies. Group discussions and replies are visible only to group members; membership is required to post.
- `GET /api/community/groups` → array `{id,name,description,member_count,joined}`. `POST /api/community/groups` with `{name,description?}` creates a group. `POST /api/community/groups/:id/join` with `{joined:boolean}` joins or leaves.
- `GET /api/community/marketplace` → array `{id,title,description,price,kind,created_by,created_at}`. `POST` with `{title,description,price?,kind?}` creates a listing (`kind` defaults to `offer`).
- `GET /api/community/polls` → array `{id,question,options:[{id,label,votes}],created_by,created_at,my_vote}`. `POST` with `{question,options:[string,string,...]}` creates a poll. `POST /api/community/polls/:id/vote` with `{option_id}` records or changes the caller's vote.
- `GET /api/community/documents` → array `{id,title,url,description,created_by,created_at}`. `POST` with `{title,url,description?}` adds a shared link (admin/staff).
- `GET /api/community/actions` → array `{id,title,description,due_at,done,created_by,created_at}`. `POST` with `{title,description?,due_at?}` creates an action item (admin/staff). `PATCH /api/community/actions/:id` with `{done:boolean}` updates it (admin/staff).

Text fields are trimmed and required fields cannot be blank; optional descriptions and marketplace fields are bounded. Collection reads are capped at 100 items. Every write and lookup enforces site membership. Demo data includes site 1 notices, a garden market event, public discussion, marketplace offer, and poll.
