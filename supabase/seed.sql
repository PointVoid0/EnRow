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
  '{"full_name":"Alex Rivera (Sample Org)","username":"alex_rivera"}',
  now(),
  now(),
  '',
  '',
  '',
  ''
),
(
  '00000000-0000-0000-0000-000000000000',
  '11111111-1111-4111-8111-111111111112',
  'authenticated',
  'authenticated',
  'attendee@example.com',
  crypt('EnRowLocalDevPass2026!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"full_name":"Maria Santos","username":"maria_santos"}',
  now(),
  now(),
  '',
  '',
  '',
  ''
)
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET username = 'alex_rivera'
WHERE id = '11111111-1111-4111-8111-111111111111'
  AND username IS NULL;

UPDATE public.profiles
SET username = 'maria_santos'
WHERE id = '11111111-1111-4111-8111-111111111112'
  AND username IS NULL;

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

-- Phase 2A Demo Past Event + Seeded Wallet Tickets for @maria_santos (attendee@example.com)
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
  '22222222-2222-4222-8222-222222222223',
  'campus-hackathon-2025',
  '11111111-1111-4111-8111-111111111111',
  'Metro Campus Civic Hackathon 2025',
  'Completed annual student builder showcase (fictional Phase 2A wallet history demo).',
  'COMPLETED',
  'PUBLIC',
  false,
  100,
  'Engineering Innovation Wing',
  '100 Sample University Ave, Quezon City, Metro Manila',
  14.6542,
  121.0691,
  'Asia/Manila',
  now() - interval '30 days',
  now() - interval '29 days 18 hours'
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
VALUES (
  '33333333-3333-4333-8333-333333333333',
  '22222222-2222-4222-8222-222222222223',
  'Participant Pass',
  'Completed hackathon entry pass',
  0,
  100,
  0,
  true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tickets (
  id,
  ticket_code,
  event_id,
  tier_id,
  user_id,
  attendee_name,
  attendee_email,
  attendee_org,
  attendee_phone,
  ra10173_consent_at,
  status,
  payment_method,
  qr_version,
  email_status,
  checked_in_at,
  checked_in_by_label
)
VALUES
  (
    '44444444-4444-4444-8444-444444444441',
    'ENR-WLT1-2026',
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333331',
    '11111111-1111-4111-8111-111111111112',
    'Maria Santos',
    'attendee@example.com',
    'Sample CS Society',
    '09170000222',
    now(),
    'ISSUED',
    'FREE',
    1,
    'SENT',
    NULL,
    NULL
  ),
  (
    '44444444-4444-4444-8444-444444444442',
    'ENR-PAST-2025',
    '22222222-2222-4222-8222-222222222223',
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111112',
    'Maria Santos',
    'attendee@example.com',
    'Sample CS Society',
    '09170000222',
    now() - interval '31 days',
    'CHECKED_IN',
    'FREE',
    1,
    'SENT',
    now() - interval '30 days',
    'Gate 1 - Alex'
  )
ON CONFLICT (id) DO NOTHING;


-- ============================================================================
-- Phase 2B Local Development Seed: Demo Accounts, Group & Group Events (Fictional)
-- ============================================================================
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
VALUES
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111113',
    'authenticated',
    'authenticated',
    'officer@example.com',
    crypt('EnRowLocalDevPass2026!', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Carlo Mendoza (Officer)","username":"carlo_mendoza"}',
    now(),
    now(),
    '',
    '',
    '',
    ''
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111114',
    'authenticated',
    'authenticated',
    'staff@example.com',
    crypt('EnRowLocalDevPass2026!', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Jamie Cruz (Gate Staff)","username":"jamie_cruz"}',
    now(),
    now(),
    '',
    '',
    '',
    ''
  )
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET username = 'carlo_mendoza'
WHERE id = '11111111-1111-4111-8111-111111111113'
  AND username IS NULL;

UPDATE public.profiles
SET username = 'jamie_cruz'
WHERE id = '11111111-1111-4111-8111-111111111114'
  AND username IS NULL;

INSERT INTO public.groups (
  id,
  slug,
  name,
  description,
  join_mode,
  join_code,
  max_members,
  created_by
)
VALUES (
  '55555555-5555-4555-8555-555555555551',
  'sample-cs-council',
  'Sample CS Student Council',
  'Fictional campus engineering and computer science organizing team for local EnRow testing.',
  'INSTANT',
  'GRP-DEMO-2026',
  100,
  '11111111-1111-4111-8111-111111111111'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.group_members (group_id, user_id, role, invited_by)
VALUES
  (
    '55555555-5555-4555-8555-555555555551',
    '11111111-1111-4111-8111-111111111111',
    'OWNER',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    '55555555-5555-4555-8555-555555555551',
    '11111111-1111-4111-8111-111111111113',
    'ADMIN',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    '55555555-5555-4555-8555-555555555551',
    '11111111-1111-4111-8111-111111111114',
    'STAFF',
    '11111111-1111-4111-8111-111111111111'
  )
ON CONFLICT (group_id, user_id) DO NOTHING;

INSERT INTO public.events (
  id,
  slug,
  host_id,
  group_id,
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
VALUES
  (
    '22222222-2222-4222-8222-222222222224',
    'cs-council-devfest-2026',
    '11111111-1111-4111-8111-111111111111',
    '55555555-5555-4555-8555-555555555551',
    'CS Council DevFest 2026',
    'Public group-hosted campus developer gathering organized by Sample CS Student Council.',
    'PUBLISHED',
    'PUBLIC',
    false,
    180,
    'College Engineering Auditorium',
    'Roxas Ave, Quezon City, Metro Manila',
    14.651200,
    121.069400,
    'Asia/Manila',
    now() + interval '14 days',
    now() + interval '14 days' + interval '5 hours'
  ),
  (
    '22222222-2222-4222-8222-222222222225',
    'cs-council-officers-sync-2026',
    '11111111-1111-4111-8111-111111111113',
    '55555555-5555-4555-8555-555555555551',
    'CS Council Officers & Volunteers Sync',
    'Internal members-only planning and gate-briefing session for Sample CS Student Council.',
    'PUBLISHED',
    'GROUP_ONLY',
    false,
    40,
    'CS Student Council Room 204',
    'Quezon City, Metro Manila',
    14.653100,
    121.068200,
    'Asia/Manila',
    now() + interval '10 days',
    now() + interval '10 days' + interval '2 hours'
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
    '33333333-3333-4333-8333-333333333334',
    '22222222-2222-4222-8222-222222222224',
    'Community Pass',
    'Open campus developer pass',
    0,
    180,
    0,
    true
  ),
  (
    '33333333-3333-4333-8333-333333333335',
    '22222222-2222-4222-8222-222222222225',
    'Member Seat',
    'Internal group member seat',
    0,
    40,
    0,
    true
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- Phase 2C Local Development Seed: PH E-Wallet Payout Channel & Paid Workshop
-- ============================================================================
INSERT INTO public.payout_channels (
  id,
  group_id,
  provider,
  label,
  account_name,
  account_number,
  qr_image_url,
  is_active,
  created_by
)
VALUES (
  '66666666-6666-4666-8666-666666666661',
  '55555555-5555-4555-8555-555555555551',
  'GCASH',
  'Sample CS Council GCash',
  'Alex Rivera (Sample Org)',
  '0917 000 0000',
  '/demo/mock-ewallet-qr.png',
  true,
  '11111111-1111-4111-8111-111111111111'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.events (
  id,
  slug,
  host_id,
  group_id,
  title,
  description,
  status,
  visibility,
  requires_approval,
  max_capacity,
  seat_hold_minutes,
  venue_name,
  venue_address,
  venue_lat,
  venue_lng,
  timezone,
  starts_at,
  ends_at
)
VALUES (
  '22222222-2222-4222-8222-222222222226',
  'campus-paid-workshop-2026',
  '11111111-1111-4111-8111-111111111111',
  '55555555-5555-4555-8555-555555555551',
  'Metro Campus Tech Summit — Paid Workshop',
  'Hands-on systems and cloud deployment workshop requiring GCash/Maya payment proof verification.',
  'PUBLISHED',
  'PUBLIC',
  false,
  60,
  20,
  'Engineering Lecture Lab 301',
  '100 Sample University Ave, Quezon City, Metro Manila',
  14.653500,
  121.068900,
  'Asia/Manila',
  now() + interval '21 days',
  now() + interval '21 days' + interval '4 hours'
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
VALUES (
  '33333333-3333-4333-8333-333333333336',
  '22222222-2222-4222-8222-222222222226',
  'Workshop Kit Pass',
  'Full workshop seat + printed handbook (₱250)',
  25000,
  60,
  0,
  true
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tickets (
  id,
  ticket_code,
  event_id,
  tier_id,
  user_id,
  attendee_name,
  attendee_email,
  attendee_org,
  attendee_phone,
  ra10173_consent_at,
  status,
  payment_method,
  expected_amount_centavos,
  hold_expires_at,
  qr_version,
  email_status
)
VALUES (
  '44444444-4444-4444-8444-444444444443',
  'ENR-PAY1-2026',
  '22222222-2222-4222-8222-222222222226',
  '33333333-3333-4333-8333-333333333336',
  '11111111-1111-4111-8111-111111111112',
  'Maria Santos',
  'attendee@example.com',
  'Sample CS Society',
  '09170000222',
  now(),
  'PENDING_PAYMENT',
  'EWALLET',
  25000,
  now() + interval '20 minutes',
  NULL,
  'SENT'
)
ON CONFLICT (id) DO NOTHING;
