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
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
