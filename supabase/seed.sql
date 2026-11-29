-- EnRow Phase 1 Local Development Seed (Strictly fictional RA 10173 synthetic data)
-- Uses deterministic UUIDs so local testing URLs remain reproducible.

INSERT INTO auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  confirmation_token,
  email_change,
  email_change_token_new,
  recovery_token
)
VALUES (
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-4111-8111-111111111111',
  'authenticated',
  'authenticated',
  'organizer@example.com',
  crypt('EnRowLocalDevPass2026!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Alex Rivera (Sample Org)"}',
  now(),
  now(),
  '',
  '',
  '',
  ''
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.events (
  id,
  slug,
  host_id,
  title,
  description,
  status,
  visibility,
  requires_approval,
  max_capacity,
  venue_name,
  venue_address,
  venue_lat,
  venue_lng,
  timezone,
  starts_at,
  ends_at
)
VALUES (
  '22222222-2222-4222-8222-222222222222',
  'campus-tech-summit-2026',
  '11111111-1111-4111-8111-111111111111',
  'Metro Campus Tech Summit 2026',
  'Annual student engineering seminar and workshop showcase (fictional seed event).',
  'PUBLISHED',
  'PUBLIC',
  false,
  120,
  'Bulwagang Rizal Hall',
  '100 Sample University Ave, Quezon City, Metro Manila',
  14.6538,
  121.0685,
  'Asia/Manila',
  now() + interval '7 days',
  now() + interval '7 days 4 hours'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.ticket_tiers (
  id,
  event_id,
  name,
  description,
  price_centavos,
  max_capacity,
  sort_order,
  is_active
)
VALUES
  (
    '33333333-3333-4333-8333-333333333331',
    '22222222-2222-4222-8222-222222222222',
    'Student Pass',
    'General student admission (free)',
    0,
    90,
    0,
    true
  ),
  (
    '33333333-3333-4333-8333-333333333332',
    '22222222-2222-4222-8222-222222222222',
    'Faculty & Guest Pass',
    'Guest and faculty seating',
    0,
    30,
    1,
    true
  )
ON CONFLICT (id) DO NOTHING;
