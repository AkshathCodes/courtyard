# Sessions and homes

Fastify cookie sessions. API responses use JSON except the alert stream, images, QR codes and file downloads. Browser writes send JSON and the `X-Courtyard: 1` header. Use `{}` for empty actions. Errors {error:string}.

GET /api/session always returns {demo:boolean,user:null OR {id,name,email,role,unit_id,unit,site_id,site},homes:[{unit_id,unit,site,role}]}.

POST /api/login {email,password}, /api/demo {id:1 through 5} (demo only), /api/switch {unit_id}, /api/register {name,email,password (12-128),code} invitation required, /api/logout {}. Refresh session afterwards. First visit demo auto-sign in Mira via /api/demo if no user. The account menu switches demo roles.


GET /api/alerts/live opens an authenticated server-sent event stream. After `ready`, an ordinary message tells the browser to fetch alerts. A `gate` event refreshes the guard or administrator queue. On `expired`, close the stream and check the session. No personal data appears in the stream. Re-read the current state on reconnect.

GET /api/alerts returns [{id,message,page,created_at,seen}] latest 50.

POST /api/alerts/read {}.

GET /api/household returns {members:[{name,role,id}],directory:[{name,unit,role}],units:[{id,label}] (units for guard, staff and admin only),listed:boolean}.

POST /api/listing {listed:boolean} opt-in.

POST /api/invite {email,role,unit_id} resident can invite resident own unit, admin any role/site unit. Returns {code} one-time, manually share securely.

POST /api/units {label} admin.

POST /api/members/remove {id,unit_id} admin. Also deletes unused site invitations sent by or to the member. For a resident, revokes the visitor, staff and material passes they created for that home. Visitors and staff already inside can still be checked out.

GET /api/qr?text=... SVG. Vendor resources /lucide.js (global lucide), /dm-sans.woff2 and /manrope.woff2 (variable), /jsqr.js (global jsQR). No CDN or external images. CSP self with data: images, inline styles allowed, NO inline scripts/onclick. Page slugs home,gate,vehicles,amenities,bills,help,community,household. Demo other users 2 admin,3 guard,4 staff,5 neighbor.
