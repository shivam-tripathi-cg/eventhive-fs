// Hand-written for the tables that exist so far. Regenerate with the Supabase CLI once more tables exist:
//   npx supabase gen types typescript --project-id <ref> > packages/shared/src/database.types.ts
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      admin_permissions: {
        Row: { key: string; description: string; sort: number };
        Insert: { key: string; description: string; sort?: number };
        Update: { key?: string; description?: string; sort?: number };
        Relationships: [];
      };
      admin_staff: {
        Row: {
          user_id: string;
          role: 'super_admin' | 'admin';
          permissions: string[];
          is_active: boolean;
          display_name: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          role: 'super_admin' | 'admin';
          permissions?: string[];
          is_active?: boolean;
          display_name?: string | null;
          created_by?: string | null;
        };
        Update: {
          role?: 'super_admin' | 'admin';
          permissions?: string[];
          is_active?: boolean;
          display_name?: string | null;
        };
        Relationships: [];
      };
      site_settings: {
        Row: { key: string; value: Json; is_public: boolean; description: string | null; updated_by: string | null; updated_at: string };
        Insert: { key: string; value?: Json; is_public?: boolean; description?: string | null };
        Update: { value?: Json; is_public?: boolean; description?: string | null };
        Relationships: [];
      };
      events: {
        Row: { id: string; slug: string; title: string; tagline: string | null; summary: string | null; category_id: string | null; event_type: string | null; status: string; starts_at: string | null; ends_at: string | null; registration_opens_at: string | null; registration_closes_at: string | null; venue: string | null; address: string | null; map_url: string | null; card_image_url: string | null; banner_url: string | null; organizer: string | null; featured_headline: string | null; key_features: string[]; updated_at: string };
        Insert: { slug: string; title: string; tagline?: string | null; summary?: string | null; category_id?: string | null; event_type?: string | null; status?: string; starts_at?: string | null; ends_at?: string | null; registration_opens_at?: string | null; registration_closes_at?: string | null; venue?: string | null; address?: string | null; map_url?: string | null; card_image_url?: string | null; banner_url?: string | null; organizer?: string | null; featured_headline?: string | null; key_features?: string[] };
        Update: { slug?: string; title?: string; tagline?: string | null; summary?: string | null; category_id?: string | null; event_type?: string | null; status?: string; starts_at?: string | null; ends_at?: string | null; registration_opens_at?: string | null; registration_closes_at?: string | null; venue?: string | null; address?: string | null; map_url?: string | null; card_image_url?: string | null; banner_url?: string | null; organizer?: string | null; featured_headline?: string | null; key_features?: string[] };
        Relationships: [];
      };
      event_sections: {
        Row: { id: string; event_id: string; kind: string; title: string | null; body: string | null; items: Json; sort: number; };
        Insert: { event_id: string; kind?: string; title?: string | null; body?: string | null; items?: Json; sort?: number; };
        Update: { kind?: string; title?: string | null; body?: string | null; items?: Json; sort?: number; };
        Relationships: [];
      };
      event_people: {
        Row: { id: string; event_id: string; name: string; role: string | null; photo_url: string | null; sort: number; };
        Insert: { event_id: string; name?: string; role?: string | null; photo_url?: string | null; sort?: number; };
        Update: { name?: string; role?: string | null; photo_url?: string | null; sort?: number; };
        Relationships: [];
      };
      event_media: {
        Row: { id: string; event_id: string; kind: string; url: string; caption: string | null; sort: number; };
        Insert: { event_id: string; kind?: string; url?: string; caption?: string | null; sort?: number; };
        Update: { kind?: string; url?: string; caption?: string | null; sort?: number; };
        Relationships: [];
      };
      wishlist: {
        Row: { user_id: string; event_id: string; created_at: string };
        Insert: { event_id: string };
        Update: { event_id?: string };
        Relationships: [];
      };
      event_categories: {
        Row: { id: string; name: string; sort: number; is_active: boolean };
        Insert: { name: string; sort?: number; is_active?: boolean };
        Update: { name?: string; sort?: number; is_active?: boolean };
        Relationships: [];
      };
      programs: {
        Row: { id: string; name: string; sort: number; is_active: boolean; created_at: string };
        Insert: { name: string; sort?: number; is_active?: boolean };
        Update: { name?: string; sort?: number; is_active?: boolean };
        Relationships: [];
      };
      registry_people: {
        Row: {
          id: string;
          gr_number: string;
          kind: 'student' | 'faculty';
          full_name: string;
          date_of_birth: string;
          gender: 'male' | 'female' | 'other';
          program_id: string | null;
          email: string;
          phone: string | null;
          is_active: boolean;
          claimed_by: string | null;
          claimed_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          gr_number: string;
          kind: 'student' | 'faculty';
          full_name: string;
          date_of_birth: string;
          gender: 'male' | 'female' | 'other';
          program_id?: string | null;
          email: string;
          phone?: string | null;
          is_active?: boolean;
        };
        Update: {
          gr_number?: string;
          kind?: 'student' | 'faculty';
          full_name?: string;
          date_of_birth?: string;
          gender?: 'male' | 'female' | 'other';
          program_id?: string | null;
          email?: string;
          phone?: string | null;
          is_active?: boolean;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          user_id: string;
          account_type: 'student' | 'faculty' | 'guest';
          registry_id: string | null;
          gr_number: string | null;
          full_name: string;
          email: string | null;
          phone: string | null;
          date_of_birth: string | null;
          gender: 'male' | 'female' | 'other' | null;
          program_name: string | null;
          organization: string | null;
          is_active: boolean;
          blocked_at: string | null;
          blocked_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        // email and is_active are locked in the database; blocking goes through set_account_blocked().
        Update: {
          full_name?: string;
          phone?: string | null;
          date_of_birth?: string | null;
          gender?: 'male' | 'female' | 'other' | null;
          organization?: string | null;
          program_name?: string | null;
        };
        Relationships: [];
      };
      verification_requests: {
        Row: {
          id: string;
          gr_number: string;
          full_name: string;
          email: string;
          phone: string | null;
          message: string | null;
          status: 'open' | 'approved' | 'rejected';
          handled_by: string | null;
          handled_at: string | null;
          created_at: string;
        };
        Insert: never;
        Update: { status?: 'open' | 'approved' | 'rejected' };
        Relationships: [];
      };
      profile_correction_requests: {
        Row: {
          id: string;
          user_id: string;
          message: string;
          status: 'open' | 'resolved';
          handled_by: string | null;
          handled_at: string | null;
          created_at: string;
        };
        Insert: { message: string };
        Update: { status?: 'open' | 'resolved' };
        Relationships: [];
      };
      audit_log: {
        Row: { id: number; actor_id: string | null; action: string; entity: string; entity_id: string | null; details: Json; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      my_admin_access: { Args: Record<PropertyKey, never>; Returns: Json };
      transfer_super_admin: { Args: { new_super_admin: string }; Returns: undefined };
      set_account_blocked: { Args: { p_user_id: string; p_blocked: boolean }; Returns: undefined };
      remove_unlisted_account: { Args: { p_user_id: string }; Returns: undefined };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
