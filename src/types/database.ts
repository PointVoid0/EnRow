
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "event_scanners": {
                  Row: {
                    "created_at": string,"event_id": string,"granted_by": string,"id": string,"revoked_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"granted_by": string,"id"?: string,"revoked_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"granted_by"?: string,"id"?: string,"revoked_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_scanners_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_scanners_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_scanners_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "banner_url": string | null,"created_at": string,"description": string,"ends_at": string,"group_id": string | null,"host_id": string,"id": string,"max_capacity": number | null,"requires_approval": boolean,"seat_hold_minutes": number,"slug": string,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"timezone": string,"title": string,"updated_at": string,"venue_address": string,"venue_lat": number | null,"venue_lng": number | null,"venue_name": string,"visibility": Database["public"]['Enums']["event_visibility"]
                  }
                  ComputedFields: never
                  Insert: {
                    "banner_url"?: string | null,"created_at"?: string,"description"?: string,"ends_at": string,"group_id"?: string | null,"host_id": string,"id"?: string,"max_capacity"?: number | null,"requires_approval"?: boolean,"seat_hold_minutes"?: number,"slug": string,"starts_at": string,"status"?: Database["public"]['Enums']["event_status"],"timezone"?: string,"title": string,"updated_at"?: string,"venue_address"?: string,"venue_lat"?: number | null,"venue_lng"?: number | null,"venue_name": string,"visibility"?: Database["public"]['Enums']["event_visibility"]
                  }
                  Update: {
                    "banner_url"?: string | null,"created_at"?: string,"description"?: string,"ends_at"?: string,"group_id"?: string | null,"host_id"?: string,"id"?: string,"max_capacity"?: number | null,"requires_approval"?: boolean,"seat_hold_minutes"?: number,"slug"?: string,"starts_at"?: string,"status"?: Database["public"]['Enums']["event_status"],"timezone"?: string,"title"?: string,"updated_at"?: string,"venue_address"?: string,"venue_lat"?: number | null,"venue_lng"?: number | null,"venue_name"?: string,"visibility"?: Database["public"]['Enums']["event_visibility"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"gate_passes": {
                  Row: {
                    "created_at": string,"created_by": string,"event_id": string,"failed_attempts": number,"id": string,"label": string,"locked_until": string | null,"pass_token_hash": string,"pin_hash": string,"revoked_at": string | null,"valid_from": string,"valid_until": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"event_id": string,"failed_attempts"?: number,"id"?: string,"label": string,"locked_until"?: string | null,"pass_token_hash": string,"pin_hash": string,"revoked_at"?: string | null,"valid_from": string,"valid_until": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"event_id"?: string,"failed_attempts"?: number,"id"?: string,"label"?: string,"locked_until"?: string | null,"pass_token_hash"?: string,"pin_hash"?: string,"revoked_at"?: string | null,"valid_from"?: string,"valid_until"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "gate_passes_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "gate_passes_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"group_invites": {
                  Row: {
                    "admin_approved_at": string | null,"admin_approved_by": string | null,"created_at": string,"expires_at": string,"group_id": string,"id": string,"invited_by": string,"invited_role": Database["public"]['Enums']["group_role"],"is_member_referral": boolean,"status": Database["public"]['Enums']["group_request_status"],"target_email_normalized": string | null,"target_user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_approved_at"?: string | null,"admin_approved_by"?: string | null,"created_at"?: string,"expires_at": string,"group_id": string,"id"?: string,"invited_by": string,"invited_role"?: Database["public"]['Enums']["group_role"],"is_member_referral"?: boolean,"status"?: Database["public"]['Enums']["group_request_status"],"target_email_normalized"?: string | null,"target_user_id"?: string | null
                  }
                  Update: {
                    "admin_approved_at"?: string | null,"admin_approved_by"?: string | null,"created_at"?: string,"expires_at"?: string,"group_id"?: string,"id"?: string,"invited_by"?: string,"invited_role"?: Database["public"]['Enums']["group_role"],"is_member_referral"?: boolean,"status"?: Database["public"]['Enums']["group_request_status"],"target_email_normalized"?: string | null,"target_user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_invites_admin_approved_by_fkey"
      columns: ["admin_approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_invites_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_invites_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_invites_target_user_id_fkey"
      columns: ["target_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_join_requests": {
                  Row: {
                    "created_at": string,"group_id": string,"id": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["group_request_status"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id": string,"id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["group_request_status"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["group_request_status"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_join_requests_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_join_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_join_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_members": {
                  Row: {
                    "group_id": string,"id": string,"invited_by": string | null,"joined_at": string,"role": Database["public"]['Enums']["group_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"id"?: string,"invited_by"?: string | null,"joined_at"?: string,"role": Database["public"]['Enums']["group_role"],"user_id": string
                  }
                  Update: {
                    "group_id"?: string,"id"?: string,"invited_by"?: string | null,"joined_at"?: string,"role"?: Database["public"]['Enums']["group_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_members_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"groups": {
                  Row: {
                    "archived_at": string | null,"avatar_url": string | null,"created_at": string,"created_by": string,"description": string,"id": string,"join_code": string,"join_mode": Database["public"]['Enums']["group_join_mode"],"max_members": number | null,"name": string,"slug": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"created_by": string,"description"?: string,"id"?: string,"join_code": string,"join_mode"?: Database["public"]['Enums']["group_join_mode"],"max_members"?: number | null,"name": string,"slug": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string,"id"?: string,"join_code"?: string,"join_mode"?: Database["public"]['Enums']["group_join_mode"],"max_members"?: number | null,"name"?: string,"slug"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "groups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payout_audit_logs": {
                  Row: {
                    "action": string,"actor_user_id": string,"created_at": string,"group_id": string | null,"id": string,"new_snapshot": Json | null,"owner_user_id": string | null,"payout_channel_id": string | null,"previous_snapshot": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_user_id": string,"created_at"?: string,"group_id"?: string | null,"id"?: string,"new_snapshot"?: Json | null,"owner_user_id"?: string | null,"payout_channel_id"?: string | null,"previous_snapshot"?: Json | null
                  }
                  Update: {
                    "action"?: string,"actor_user_id"?: string,"created_at"?: string,"group_id"?: string | null,"id"?: string,"new_snapshot"?: Json | null,"owner_user_id"?: string | null,"payout_channel_id"?: string | null,"previous_snapshot"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payout_audit_logs_payout_channel_id_fkey"
      columns: ["payout_channel_id"]
isOneToOne: false
      referencedRelation: "payout_channels"
      referencedColumns: ["id"]
    }
                  ]
                },"payout_channels": {
                  Row: {
                    "account_name": string,"account_number": string,"created_at": string,"created_by": string,"group_id": string | null,"id": string,"is_active": boolean,"label": string,"owner_user_id": string | null,"provider": Database["public"]['Enums']["payout_provider"],"qr_image_url": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_name": string,"account_number": string,"created_at"?: string,"created_by": string,"group_id"?: string | null,"id"?: string,"is_active"?: boolean,"label": string,"owner_user_id"?: string | null,"provider": Database["public"]['Enums']["payout_provider"],"qr_image_url": string,"updated_at"?: string
                  }
                  Update: {
                    "account_name"?: string,"account_number"?: string,"created_at"?: string,"created_by"?: string,"group_id"?: string | null,"id"?: string,"is_active"?: boolean,"label"?: string,"owner_user_id"?: string | null,"provider"?: Database["public"]['Enums']["payout_provider"],"qr_image_url"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payout_channels_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payout_channels_owner_user_id_fkey"
      columns: ["owner_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"email": string,"full_name": string,"id": string,"show_events_attended": boolean,"show_groups_joined": boolean,"updated_at": string,"username": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"email": string,"full_name": string,"id": string,"show_events_attended"?: boolean,"show_groups_joined"?: boolean,"updated_at"?: string,"username"?: string | null
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"show_events_attended"?: boolean,"show_groups_joined"?: boolean,"updated_at"?: string,"username"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"ticket_audit_logs": {
                  Row: {
                    "action": Database["public"]['Enums']["ticket_audit_action"],"actor_label": string,"actor_user_id": string | null,"created_at": string,"event_id": string,"id": string,"metadata": NonNullable<Json>,"reason": string | null,"ticket_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": Database["public"]['Enums']["ticket_audit_action"],"actor_label": string,"actor_user_id"?: string | null,"created_at"?: string,"event_id": string,"id"?: string,"metadata"?: NonNullable<Json>,"reason"?: string | null,"ticket_id": string
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["ticket_audit_action"],"actor_label"?: string,"actor_user_id"?: string | null,"created_at"?: string,"event_id"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"reason"?: string | null,"ticket_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_audit_logs_actor_user_id_fkey"
      columns: ["actor_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ticket_audit_logs_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ticket_audit_logs_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"ticket_recovery_tokens": {
                  Row: {
                    "created_at": string,"expires_at": string,"id": string,"purpose": string,"ticket_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at": string,"id"?: string,"purpose": string,"ticket_id": string,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"id"?: string,"purpose"?: string,"ticket_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_recovery_tokens_ticket_id_fkey"
      columns: ["ticket_id"]
isOneToOne: false
      referencedRelation: "tickets"
      referencedColumns: ["id"]
    }
                  ]
                },"ticket_tiers": {
                  Row: {
                    "created_at": string,"description": string,"event_id": string,"id": string,"is_active": boolean,"max_capacity": number | null,"name": string,"price_centavos": number,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string,"event_id": string,"id"?: string,"is_active"?: boolean,"max_capacity"?: number | null,"name": string,"price_centavos"?: number,"sort_order"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"event_id"?: string,"id"?: string,"is_active"?: boolean,"max_capacity"?: number | null,"name"?: string,"price_centavos"?: number,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ticket_tiers_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"tickets": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"attendee_email": string,"attendee_email_normalized": string,"attendee_name": string,"attendee_org": string,"attendee_phone": string,"checked_in_at": string | null,"checked_in_by": string | null,"checked_in_by_label": string | null,"created_at": string,"email_error": string | null,"email_sent_at": string | null,"email_status": Database["public"]['Enums']["email_delivery_status"],"event_id": string,"expected_amount_centavos": number,"hold_expires_at": string | null,"id": string,"payment_method": Database["public"]['Enums']["payment_method"],"payment_proof_path": string | null,"payment_proof_purged_at": string | null,"payment_proof_uploaded_at": string | null,"payment_ref_normalized": string | null,"payout_channel_id": string | null,"qr_version": number | null,"ra10173_consent_at": string,"rejection_reason": string | null,"revocation_reason": string | null,"status": Database["public"]['Enums']["ticket_status"],"ticket_code": string,"tier_id": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"attendee_email": string,"attendee_email_normalized"?: never,"attendee_name": string,"attendee_org"?: string,"attendee_phone": string,"checked_in_at"?: string | null,"checked_in_by"?: string | null,"checked_in_by_label"?: string | null,"created_at"?: string,"email_error"?: string | null,"email_sent_at"?: string | null,"email_status"?: Database["public"]['Enums']["email_delivery_status"],"event_id": string,"expected_amount_centavos"?: number,"hold_expires_at"?: string | null,"id"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"],"payment_proof_path"?: string | null,"payment_proof_purged_at"?: string | null,"payment_proof_uploaded_at"?: string | null,"payment_ref_normalized"?: string | null,"payout_channel_id"?: string | null,"qr_version"?: number | null,"ra10173_consent_at": string,"rejection_reason"?: string | null,"revocation_reason"?: string | null,"status": Database["public"]['Enums']["ticket_status"],"ticket_code": string,"tier_id": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"attendee_email"?: string,"attendee_email_normalized"?: never,"attendee_name"?: string,"attendee_org"?: string,"attendee_phone"?: string,"checked_in_at"?: string | null,"checked_in_by"?: string | null,"checked_in_by_label"?: string | null,"created_at"?: string,"email_error"?: string | null,"email_sent_at"?: string | null,"email_status"?: Database["public"]['Enums']["email_delivery_status"],"event_id"?: string,"expected_amount_centavos"?: number,"hold_expires_at"?: string | null,"id"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"],"payment_proof_path"?: string | null,"payment_proof_purged_at"?: string | null,"payment_proof_uploaded_at"?: string | null,"payment_ref_normalized"?: string | null,"payout_channel_id"?: string | null,"qr_version"?: number | null,"ra10173_consent_at"?: string,"rejection_reason"?: string | null,"revocation_reason"?: string | null,"status"?: Database["public"]['Enums']["ticket_status"],"ticket_code"?: string,"tier_id"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tickets_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_checked_in_by_fkey"
      columns: ["checked_in_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_tier_id_fkey"
      columns: ["tier_id"]
isOneToOne: false
      referencedRelation: "ticket_tiers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "accept_group_invite":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"admin_manual_checkin":
{ Args: { "p_actor_label": string,"p_actor_user_id": string,"p_reason": string,"p_ticket_id": string }; Returns: Json
                           },
"admin_undo_checkin":
{ Args: { "p_actor_label": string,"p_actor_user_id": string,"p_reason": string,"p_ticket_id": string }; Returns: Json
                           },
"approve_group_join_request":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"can_manage_event":
{ Args: { "p_event_id": string,"p_user_id": string }; Returns: boolean
                           },
"checkin_ticket_atomic":
{ Args: { "p_actor_label": string,"p_actor_user_id": string,"p_event_id": string,"p_method"?: string,"p_ticket_id": string }; Returns: Json
                           },
"close_or_archive_group":
{ Args: { "p_group_id": string }; Returns: Json
                           },
"create_group_with_owner":
{ Args: { "p_avatar_url": string,"p_description": string,"p_join_code": string,"p_join_mode": Database["public"]['Enums']["group_join_mode"],"p_max_members": number,"p_name": string,"p_slug": string }; Returns: Json
                           },
"decline_group_invite":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"expire_stale_ticket_holds":
{ Args: { "p_event_id"?: string }; Returns: number
                           },
"get_event_availability":
{ Args: { "p_event_id": string }; Returns: Json
                           },
"get_public_group":
{ Args: { "p_slug": string }; Returns: Json
                           },
"get_public_profile":
{ Args: { "p_username": string }; Returns: Json
                           },
"has_group_role":
{ Args: { "p_group_id": string,"p_roles": (Database["public"]['Enums']["group_role"])[],"p_user_id": string }; Returns: boolean
                           },
"join_group_by_code":
{ Args: { "p_join_code": string }; Returns: Json
                           },
"leave_or_remove_group_member":
{ Args: { "p_group_id": string,"p_target_user_id": string }; Returns: Json
                           },
"link_verified_group_invites":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"link_verified_guest_tickets":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"preview_group_by_join_code":
{ Args: { "p_join_code": string }; Returns: Json
                           },
"reject_group_join_request":
{ Args: { "p_request_id": string }; Returns: Json
                           },
"reserve_ticket_seat":
{ Args: { "p_attendee_email": string,"p_attendee_name": string,"p_attendee_org": string,"p_attendee_phone": string,"p_event_id": string,"p_ra10173_consent_at": string,"p_ticket_code": string,"p_tier_id": string,"p_user_id"?: string }; Returns: Json
                           },
"search_public_directory":
{ Args: { "p_limit"?: number,"p_query": string }; Returns: Json
                           },
"submit_payment_proof":
{ Args: { "p_actor_user_id"?: string,"p_payment_ref_raw": string,"p_payout_channel_id": string,"p_proof_path": string,"p_ticket_id": string }; Returns: Json
                           },
"transfer_group_ownership":
{ Args: { "p_group_id": string,"p_new_owner_id": string }; Returns: Json
                           },
"update_group_member_role":
{ Args: { "p_group_id": string,"p_new_role": Database["public"]['Enums']["group_role"],"p_target_user_id": string }; Returns: Json
                           }
          }
          Enums: {
            "email_delivery_status": "PENDING"|"SENT"|"FAILED","event_status": "DRAFT"|"PUBLISHED"|"REGISTRATION_CLOSED"|"COMPLETED"|"CANCELLED","event_visibility": "PUBLIC"|"UNLISTED"|"GROUP_ONLY","group_join_mode": "INSTANT"|"APPROVAL_REQUIRED","group_request_status": "PENDING"|"APPROVED"|"REJECTED"|"CANCELLED","group_role": "OWNER"|"ADMIN"|"STAFF"|"MEMBER","payment_method": "FREE"|"EWALLET"|"CASH_ONSITE","payout_provider": "GCASH"|"MAYA"|"MARIBANK"|"GOTYME"|"OTHER_EWALLET","ticket_audit_action": "APPROVED"|"REJECTED"|"CHECKED_IN"|"MANUAL_CHECKIN"|"UNDO_CHECKIN"|"REVOKED"|"EMAIL_RESENT"|"RECOVERY_REQUESTED"|"PAYMENT_PROOF_SUBMITTED","ticket_status": "PENDING_PAYMENT"|"PENDING_VERIFICATION"|"PENDING_APPROVAL"|"ISSUED"|"CHECKED_IN"|"EXPIRED"|"REJECTED"|"REVOKED"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "email_delivery_status": ["PENDING", "SENT", "FAILED"],"event_status": ["DRAFT", "PUBLISHED", "REGISTRATION_CLOSED", "COMPLETED", "CANCELLED"],"event_visibility": ["PUBLIC", "UNLISTED", "GROUP_ONLY"],"group_join_mode": ["INSTANT", "APPROVAL_REQUIRED"],"group_request_status": ["PENDING", "APPROVED", "REJECTED", "CANCELLED"],"group_role": ["OWNER", "ADMIN", "STAFF", "MEMBER"],"payment_method": ["FREE", "EWALLET", "CASH_ONSITE"],"payout_provider": ["GCASH", "MAYA", "MARIBANK", "GOTYME", "OTHER_EWALLET"],"ticket_audit_action": ["APPROVED", "REJECTED", "CHECKED_IN", "MANUAL_CHECKIN", "UNDO_CHECKIN", "REVOKED", "EMAIL_RESENT", "RECOVERY_REQUESTED", "PAYMENT_PROOF_SUBMITTED"],"ticket_status": ["PENDING_PAYMENT", "PENDING_VERIFICATION", "PENDING_APPROVAL", "ISSUED", "CHECKED_IN", "EXPIRED", "REJECTED", "REVOKED"]
          }
        }
} as const
