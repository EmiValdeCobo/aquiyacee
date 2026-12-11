// Generado desde el proyecto Supabase `aquiyace`. No editar a mano.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      claim_tickets: {
        Row: {
          anon_user_id: string
          expires_at: string
          ticket_hash: string
        }
        ComputedFields: never
        Insert: {
          anon_user_id: string
          expires_at: string
          ticket_hash: string
        }
        Update: {
          anon_user_id?: string
          expires_at?: string
          ticket_hash?: string
        }
        Relationships: []
      }
      comments: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          display_name: string | null
          encouragement:
            | Database["public"]["Enums"]["encouragement_kind"]
            | null
          id: string
          locale: Database["public"]["Enums"]["content_locale"]
          moderation_attempts: number
          moderation_lease_until: string | null
          moderation_status: Database["public"]["Enums"]["moderation_status"]
          tomb_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          display_name?: string | null
          encouragement?:
            | Database["public"]["Enums"]["encouragement_kind"]
            | null
          id?: string
          locale?: Database["public"]["Enums"]["content_locale"]
          moderation_attempts?: number
          moderation_lease_until?: string | null
          moderation_status?: Database["public"]["Enums"]["moderation_status"]
          tomb_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          display_name?: string | null
          encouragement?:
            | Database["public"]["Enums"]["encouragement_kind"]
            | null
          id?: string
          locale?: Database["public"]["Enums"]["content_locale"]
          moderation_attempts?: number
          moderation_lease_until?: string | null
          moderation_status?: Database["public"]["Enums"]["moderation_status"]
          tomb_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comments_tomb_id_fkey"
            columns: ["tomb_id"]
            isOneToOne: false
            referencedRelation: "tombs"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_log: {
        Row: {
          category: Database["public"]["Enums"]["moderation_category"]
          confidence: number | null
          created_at: string
          decision: Database["public"]["Enums"]["moderation_status"]
          id: number
          model: string | null
          reason: string | null
          target: Database["public"]["Enums"]["moderation_target"]
          target_id: string
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["moderation_category"]
          confidence?: number | null
          created_at?: string
          decision: Database["public"]["Enums"]["moderation_status"]
          id?: never
          model?: string | null
          reason?: string | null
          target: Database["public"]["Enums"]["moderation_target"]
          target_id: string
        }
        Update: {
          category?: Database["public"]["Enums"]["moderation_category"]
          confidence?: number | null
          created_at?: string
          decision?: Database["public"]["Enums"]["moderation_status"]
          id?: never
          model?: string | null
          reason?: string | null
          target?: Database["public"]["Enums"]["moderation_target"]
          target_id?: string
        }
        Relationships: []
      }
      reactions: {
        Row: {
          actor_id: string
          created_at: string
          day: string
          kind: Database["public"]["Enums"]["reaction_kind"]
          tomb_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          day?: string
          kind: Database["public"]["Enums"]["reaction_kind"]
          tomb_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          day?: string
          kind?: Database["public"]["Enums"]["reaction_kind"]
          tomb_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reactions_tomb_id_fkey"
            columns: ["tomb_id"]
            isOneToOne: false
            referencedRelation: "tombs"
            referencedColumns: ["id"]
          },
        ]
      }
      tombs: {
        Row: {
          candle_count: number
          created_at: string
          death_cause: Database["public"]["Enums"]["death_cause"]
          death_note: string | null
          description: string | null
          design: Database["public"]["Enums"]["tomb_design"]
          embedding: unknown
          flower_count: number
          github_username: string
          github_verified: boolean
          id: string
          live_url: string | null
          locale: Database["public"]["Enums"]["content_locale"]
          memorable: string | null
          moderation_attempts: number
          moderation_lease_until: string | null
          moderation_status: Database["public"]["Enums"]["moderation_status"]
          owner_id: string | null
          palette: Database["public"]["Enums"]["tomb_palette"]
          project_name: string
          repo_url: string | null
          revival_count: number
          same_idea_count: number
          slug: string
        }
        ComputedFields: never
        Insert: {
          candle_count?: number
          created_at?: string
          death_cause: Database["public"]["Enums"]["death_cause"]
          death_note?: string | null
          description?: string | null
          design: Database["public"]["Enums"]["tomb_design"]
          embedding?: unknown
          flower_count?: number
          github_username: string
          github_verified?: boolean
          id?: string
          live_url?: string | null
          locale?: Database["public"]["Enums"]["content_locale"]
          memorable?: string | null
          moderation_attempts?: number
          moderation_lease_until?: string | null
          moderation_status?: Database["public"]["Enums"]["moderation_status"]
          owner_id?: string | null
          palette: Database["public"]["Enums"]["tomb_palette"]
          project_name: string
          repo_url?: string | null
          revival_count?: number
          same_idea_count?: number
          slug: string
        }
        Update: {
          candle_count?: number
          created_at?: string
          death_cause?: Database["public"]["Enums"]["death_cause"]
          death_note?: string | null
          description?: string | null
          design?: Database["public"]["Enums"]["tomb_design"]
          embedding?: unknown
          flower_count?: number
          github_username?: string
          github_verified?: boolean
          id?: string
          live_url?: string | null
          locale?: Database["public"]["Enums"]["content_locale"]
          memorable?: string | null
          moderation_attempts?: number
          moderation_lease_until?: string | null
          moderation_status?: Database["public"]["Enums"]["moderation_status"]
          owner_id?: string | null
          palette?: Database["public"]["Enums"]["tomb_palette"]
          project_name?: string
          repo_url?: string | null
          revival_count?: number
          same_idea_count?: number
          slug?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      apply_moderation_decision: {
        Args: {
          p_category: Database["public"]["Enums"]["moderation_category"]
          p_confidence: number
          p_decision: Database["public"]["Enums"]["moderation_status"]
          p_id: string
          p_model: string
          p_reason: string
          p_target: Database["public"]["Enums"]["moderation_target"]
        }
        Returns: boolean
      }
      claim_moderation_batch: {
        Args: { p_limit?: number }
        Returns: {
          fields: Json
          id: string
          locale: Database["public"]["Enums"]["content_locale"]
          target: Database["public"]["Enums"]["moderation_target"]
        }[]
      }
      create_claim_ticket: { Args: Record<PropertyKey, never>; Returns: string }
      my_tombs: {
        Args: Record<PropertyKey, never>
        Returns: {
          candle_count: number
          comment_count: number
          created_at: string
          design: Database["public"]["Enums"]["tomb_design"]
          flower_count: number
          id: string
          moderation_status: Database["public"]["Enums"]["moderation_status"]
          palette: Database["public"]["Enums"]["tomb_palette"]
          project_name: string
          revival_count: number
          same_idea_count: number
          slug: string
        }[]
      }
      react: {
        Args: {
          p_kind: Database["public"]["Enums"]["reaction_kind"]
          p_tomb_id: string
        }
        Returns: {
          candle_count: number
          flower_count: number
          inserted: boolean
        }[]
      }
      redeem_claim_ticket: { Args: { p_ticket: string }; Returns: number }
      similar_tombs: {
        Args: { p_limit?: number; p_tomb_id: string }
        Returns: Json
      }
      sync_github_verification: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
    }
    Enums: {
      content_locale: "en" | "es"
      death_cause:
        | "lost_motivation"
        | "no_time"
        | "too_complex"
        | "no_users"
        | "no_money"
        | "better_alternative"
        | "technical_blocker"
        | "learned_enough"
        | "other"
      encouragement_kind: "keep_going" | "would_use" | "same_idea"
      moderation_category:
        | "none"
        | "hate"
        | "harassment"
        | "violence"
        | "sexual"
        | "self_harm"
        | "personal_data"
        | "spam"
        | "malicious_link"
        | "impersonation"
        | "illegal"
        | "mockery"
        | "profanity"
        | "max_attempts"
      moderation_status: "pending" | "approved" | "flagged" | "hidden"
      moderation_target: "tomb" | "comment"
      reaction_kind: "candle" | "flower"
      tomb_design:
        | "classic"
        | "slab"
        | "obelisk"
        | "pixel"
        | "arch"
        | "cross"
        | "celtic"
        | "old"
        | "gothic"
      tomb_palette:
        | "granite"
        | "marble"
        | "sandstone"
        | "slate"
        | "moss"
        | "dusk"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      content_locale: ["en", "es"],
      death_cause: [
        "lost_motivation",
        "no_time",
        "too_complex",
        "no_users",
        "no_money",
        "better_alternative",
        "technical_blocker",
        "learned_enough",
        "other",
      ],
      encouragement_kind: ["keep_going", "would_use", "same_idea"],
      moderation_category: [
        "none",
        "hate",
        "harassment",
        "violence",
        "sexual",
        "self_harm",
        "personal_data",
        "spam",
        "malicious_link",
        "impersonation",
        "illegal",
        "mockery",
        "profanity",
        "max_attempts",
      ],
      moderation_status: ["pending", "approved", "flagged", "hidden"],
      moderation_target: ["tomb", "comment"],
      reaction_kind: ["candle", "flower"],
      tomb_design: [
        "classic",
        "slab",
        "obelisk",
        "pixel",
        "arch",
        "cross",
        "celtic",
        "old",
        "gothic",
      ],
      tomb_palette: ["granite", "marble", "sandstone", "slate", "moss", "dusk"],
    },
  },
} as const
