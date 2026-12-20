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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      admin_emails: {
        Row: {
          created_at: string
          email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
        }
        Update: {
          created_at?: string
          email?: string
        }
        Relationships: []
      }
      articles: {
        Row: {
          author_name: string | null
          category: string | null
          content: string
          cover_image: string | null
          created_at: string
          excerpt: string | null
          featured_product_ids: string[]
          id: string
          meta_description: string | null
          meta_title: string | null
          published_at: string | null
          read_time_minutes: number | null
          slug: string
          status: string
          tags: string[]
          title: string
          updated_at: string
          views_count: number
        }
        ComputedFields: never
        Insert: {
          author_name?: string | null
          category?: string | null
          content: string
          cover_image?: string | null
          created_at?: string
          excerpt?: string | null
          featured_product_ids?: string[]
          id?: string
          meta_description?: string | null
          meta_title?: string | null
          published_at?: string | null
          read_time_minutes?: number | null
          slug: string
          status?: string
          tags?: string[]
          title: string
          updated_at?: string
          views_count?: number
        }
        Update: {
          author_name?: string | null
          category?: string | null
          content?: string
          cover_image?: string | null
          created_at?: string
          excerpt?: string | null
          featured_product_ids?: string[]
          id?: string
          meta_description?: string | null
          meta_title?: string | null
          published_at?: string | null
          read_time_minutes?: number | null
          slug?: string
          status?: string
          tags?: string[]
          title?: string
          updated_at?: string
          views_count?: number
        }
        Relationships: []
      }
      cart_items: {
        Row: {
          created_at: string
          id: string
          insole: string | null
          insole_id: string | null
          mode: string
          outsole: string | null
          outsole_id: string | null
          product_id: string
          quantity: number
          size: string
          stitching: string | null
          updated_at: string
          user_id: string
          variant_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          insole?: string | null
          insole_id?: string | null
          mode: string
          outsole?: string | null
          outsole_id?: string | null
          product_id: string
          quantity: number
          size: string
          stitching?: string | null
          updated_at?: string
          user_id: string
          variant_key: string
        }
        Update: {
          created_at?: string
          id?: string
          insole?: string | null
          insole_id?: string | null
          mode?: string
          outsole?: string | null
          outsole_id?: string | null
          product_id?: string
          quantity?: number
          size?: string
          stitching?: string | null
          updated_at?: string
          user_id?: string
          variant_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_items_insole_id_fkey"
            columns: ["insole_id"]
            isOneToOne: false
            referencedRelation: "sole_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_items_outsole_id_fkey"
            columns: ["outsole_id"]
            isOneToOne: false
            referencedRelation: "sole_options"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "catalog_size_availability"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_sales_stats"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "cart_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_import_batches: {
        Row: {
          channel: string
          completed_at: string | null
          created_at: string
          error_message: string | null
          file_name: string
          file_size_bytes: number
          id: string
          imported_by: string
          items_inserted: number
          orders_inserted: number
          recovery_result: Json | null
          request_digest: string | null
          row_count: number
          rows_skipped: number
          status: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          file_name: string
          file_size_bytes: number
          id?: string
          imported_by?: string
          items_inserted?: number
          orders_inserted?: number
          recovery_result?: Json | null
          request_digest?: string | null
          row_count: number
          rows_skipped?: number
          status?: string
        }
        Update: {
          channel?: string
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          file_name?: string
          file_size_bytes?: number
          id?: string
          imported_by?: string
          items_inserted?: number
          orders_inserted?: number
          recovery_result?: Json | null
          request_digest?: string | null
          row_count?: number
          rows_skipped?: number
          status?: string
        }
        Relationships: []
      }
      marketplace_order_items: {
        Row: {
          created_at: string
          external_item_id: string | null
          id: string
          line_total: number
          marketplace_order_id: string
          product_name: string
          quantity: number
          returned_quantity: number | null
          row_hash: string
          sku: string | null
          unit_price: number
          variation: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_item_id?: string | null
          id?: string
          line_total: number
          marketplace_order_id: string
          product_name: string
          quantity: number
          returned_quantity?: number | null
          row_hash: string
          sku?: string | null
          unit_price: number
          variation?: string | null
        }
        Update: {
          created_at?: string
          external_item_id?: string | null
          id?: string
          line_total?: number
          marketplace_order_id?: string
          product_name?: string
          quantity?: number
          returned_quantity?: number | null
          row_hash?: string
          sku?: string | null
          unit_price?: number
          variation?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_order_items_marketplace_order_id_fkey"
            columns: ["marketplace_order_id"]
            isOneToOne: false
            referencedRelation: "marketplace_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_orders: {
        Row: {
          batch_id: string
          channel: string
          created_at: string
          external_order_id: string
          external_order_status: string | null
          id: string
          imported_by: string
          order_date: string
          order_total: number
          payment_method: string | null
          payment_total: number | null
          return_status: string | null
          row_hash: string
          shipping_courier: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id: string
          channel: string
          created_at?: string
          external_order_id: string
          external_order_status?: string | null
          id?: string
          imported_by?: string
          order_date: string
          order_total: number
          payment_method?: string | null
          payment_total?: number | null
          return_status?: string | null
          row_hash: string
          shipping_courier?: string | null
        }
        Update: {
          batch_id?: string
          channel?: string
          created_at?: string
          external_order_id?: string
          external_order_status?: string | null
          id?: string
          imported_by?: string
          order_date?: string
          order_total?: number
          payment_method?: string | null
          payment_total?: number | null
          return_status?: string | null
          row_hash?: string
          shipping_courier?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_orders_batch_id_channel_fkey"
            columns: ["batch_id", "channel"]
            isOneToOne: false
            referencedRelation: "marketplace_import_batches"
            referencedColumns: ["id", "channel"]
          },
        ]
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          insole_model: string | null
          order_id: string
          outsole_model: string | null
          price: number
          product_id: string
          product_image: string | null
          product_name: string
          quantity: number
          size: string
          sku: string | null
          stock_mode: string
          unit_cost: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          insole_model?: string | null
          order_id: string
          outsole_model?: string | null
          price: number
          product_id: string
          product_image?: string | null
          product_name: string
          quantity: number
          size: string
          sku?: string | null
          stock_mode: string
          unit_cost?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          insole_model?: string | null
          order_id?: string
          outsole_model?: string | null
          price?: number
          product_id?: string
          product_image?: string | null
          product_name?: string
          quantity?: number
          size?: string
          sku?: string | null
          stock_mode?: string
          unit_cost?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "catalog_size_availability"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_sales_stats"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          allocation_state: string
          cancel_reason: string | null
          charged_weight_grams: number
          cod_fee: number
          cod_verified_at: string | null
          completed_at: string | null
          courier: string
          created_at: string
          customer_address: string
          customer_email: string | null
          customer_name: string
          customer_phone: string
          destination_key: string
          fulfillment_status: string
          hold_expires_at: string
          id: string
          notes: string | null
          origin_key: string
          paid_at: string | null
          payment_method: string
          payment_status: string
          quote_expires_at: string
          quote_reference: string
          request_fingerprint: string
          request_key: string
          return_window_ends_at: string | null
          review_reason: string | null
          shipped_at: string | null
          shipping_cost: number
          shipping_eta: string | null
          shipping_provider: string
          shipping_service: string
          status: string | null
          stock_committed_at: string | null
          stock_released_at: string | null
          stock_restocked_at: string | null
          subtotal: number
          total_amount: number
          tracking_number: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          allocation_state: string
          cancel_reason?: string | null
          charged_weight_grams: number
          cod_fee?: number
          cod_verified_at?: string | null
          completed_at?: string | null
          courier: string
          created_at?: string
          customer_address: string
          customer_email?: string | null
          customer_name: string
          customer_phone: string
          destination_key: string
          fulfillment_status: string
          hold_expires_at: string
          id?: string
          notes?: string | null
          origin_key: string
          paid_at?: string | null
          payment_method: string
          payment_status?: string
          quote_expires_at: string
          quote_reference: string
          request_fingerprint: string
          request_key: string
          return_window_ends_at?: string | null
          review_reason?: string | null
          shipped_at?: string | null
          shipping_cost: number
          shipping_eta?: string | null
          shipping_provider: string
          shipping_service: string
          status?: never
          stock_committed_at?: string | null
          stock_released_at?: string | null
          stock_restocked_at?: string | null
          subtotal: number
          total_amount: number
          tracking_number?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          allocation_state?: string
          cancel_reason?: string | null
          charged_weight_grams?: number
          cod_fee?: number
          cod_verified_at?: string | null
          completed_at?: string | null
          courier?: string
          created_at?: string
          customer_address?: string
          customer_email?: string | null
          customer_name?: string
          customer_phone?: string
          destination_key?: string
          fulfillment_status?: string
          hold_expires_at?: string
          id?: string
          notes?: string | null
          origin_key?: string
          paid_at?: string | null
          payment_method?: string
          payment_status?: string
          quote_expires_at?: string
          quote_reference?: string
          request_fingerprint?: string
          request_key?: string
          return_window_ends_at?: string | null
          review_reason?: string | null
          shipped_at?: string | null
          shipping_cost?: number
          shipping_eta?: string | null
          shipping_provider?: string
          shipping_service?: string
          status?: never
          stock_committed_at?: string | null
          stock_released_at?: string | null
          stock_restocked_at?: string | null
          subtotal?: number
          total_amount?: number
          tracking_number?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_attempts: {
        Row: {
          amount: number
          applied_at: string | null
          attempt_key: string
          check_attempts: number
          created_at: string
          environment: string
          external_order_id: string
          id: string
          last_verified_at: string | null
          last_verified_notification_at: string | null
          method: string
          next_check_at: string
          order_id: string
          provider: string
          provider_expires_at: string | null
          provider_status: string | null
          provider_transaction_id: string | null
          refund_amount: number
          refunded_at: string | null
          review_reason: string | null
          settled_at: string | null
          snap_requested_at: string | null
          snap_token: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          applied_at?: string | null
          attempt_key: string
          check_attempts?: number
          created_at?: string
          environment: string
          external_order_id: string
          id?: string
          last_verified_at?: string | null
          last_verified_notification_at?: string | null
          method: string
          next_check_at?: string
          order_id: string
          provider: string
          provider_expires_at?: string | null
          provider_status?: string | null
          provider_transaction_id?: string | null
          refund_amount?: number
          refunded_at?: string | null
          review_reason?: string | null
          settled_at?: string | null
          snap_requested_at?: string | null
          snap_token?: string | null
          status: string
          updated_at?: string
        }
        Update: {
          amount?: number
          applied_at?: string | null
          attempt_key?: string
          check_attempts?: number
          created_at?: string
          environment?: string
          external_order_id?: string
          id?: string
          last_verified_at?: string | null
          last_verified_notification_at?: string | null
          method?: string
          next_check_at?: string
          order_id?: string
          provider?: string
          provider_expires_at?: string | null
          provider_status?: string | null
          provider_transaction_id?: string | null
          refund_amount?: number
          refunded_at?: string | null
          review_reason?: string | null
          settled_at?: string | null
          snap_requested_at?: string | null
          snap_token?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_attempts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      product_size_stocks: {
        Row: {
          product_id: string
          size: string
          stock: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          product_id: string
          size: string
          stock: number
          updated_at?: string
        }
        Update: {
          product_id?: string
          size?: string
          stock?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_size_stocks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "catalog_size_availability"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_size_stocks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_sales_stats"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_size_stocks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: string
          color: string | null
          cost_price: number | null
          created_at: string
          description: string | null
          gallery_urls: NonNullable<Json>
          id: string
          image_url: string | null
          insole_option_ids: string[]
          is_b2b: boolean
          material: string | null
          min_stock: number
          model: string | null
          model_type: string | null
          name: string
          outsole_option_ids: string[]
          price: number
          seo_description: string | null
          seo_title: string | null
          sizes: string[] | null
          status: string
          stock: number | null
          stock_mode: string
          stock_revision: number
          updated_at: string
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          color?: string | null
          cost_price?: number | null
          created_at?: string
          description?: string | null
          gallery_urls?: NonNullable<Json>
          id?: string
          image_url?: string | null
          insole_option_ids?: string[]
          is_b2b?: boolean
          material?: string | null
          min_stock?: number
          model?: string | null
          model_type?: string | null
          name: string
          outsole_option_ids?: string[]
          price: number
          seo_description?: string | null
          seo_title?: string | null
          sizes?: string[] | null
          status?: string
          stock?: number | null
          stock_mode?: string
          stock_revision?: number
          updated_at?: string
          weight_grams?: number | null
        }
        Update: {
          category?: string
          color?: string | null
          cost_price?: number | null
          created_at?: string
          description?: string | null
          gallery_urls?: NonNullable<Json>
          id?: string
          image_url?: string | null
          insole_option_ids?: string[]
          is_b2b?: boolean
          material?: string | null
          min_stock?: number
          model?: string | null
          model_type?: string | null
          name?: string
          outsole_option_ids?: string[]
          price?: number
          seo_description?: string | null
          seo_title?: string | null
          sizes?: string[] | null
          status?: string
          stock?: number | null
          stock_mode?: string
          stock_revision?: number
          updated_at?: string
          weight_grams?: number | null
        }
        Relationships: []
      }
      sole_options: {
        Row: {
          created_at: string
          id: string
          image_url: string
          is_active: boolean
          name: string
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url: string
          is_active?: boolean
          name: string
          type: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string
          is_active?: boolean
          name?: string
          type?: string
        }
        Relationships: []
      }
      user_addresses: {
        Row: {
          benchmark_notes: string | null
          city: string | null
          created_at: string
          district: string | null
          full_address: string
          id: string
          is_default: boolean
          label_name: string | null
          latitude: number | null
          longitude: number | null
          postal_code: string | null
          provider_destination_key: string | null
          province: string | null
          recipient_name: string
          recipient_phone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          benchmark_notes?: string | null
          city?: string | null
          created_at?: string
          district?: string | null
          full_address: string
          id?: string
          is_default?: boolean
          label_name?: string | null
          latitude?: number | null
          longitude?: number | null
          postal_code?: string | null
          provider_destination_key?: string | null
          province?: string | null
          recipient_name: string
          recipient_phone: string
          updated_at?: string
          user_id: string
        }
        Update: {
          benchmark_notes?: string | null
          city?: string | null
          created_at?: string
          district?: string | null
          full_address?: string
          id?: string
          is_default?: boolean
          label_name?: string | null
          latitude?: number | null
          longitude?: number | null
          postal_code?: string | null
          provider_destination_key?: string | null
          province?: string | null
          recipient_name?: string
          recipient_phone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      catalog_size_availability: {
        Row: {
          available: number | null
          product_id: string | null
          size: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      product_sales_stats: {
        Row: {
          product_id: string | null
          total_sold: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      adjust_product_stock: {
        Args: {
          delta: number
          expected_revision: number
          product: string
          shoe_size: string
        }
        Returns: number
      }
      advance_admin_order: {
        Args: {
          operation: string
          return_days?: number
          target: string
          tracking?: string
        }
        Returns: string
      }
      analytics_sales_coverage: {
        Args: Record<PropertyKey, never>
        Returns: {
          channel: string
          first_day: string
          last_day: string
        }[]
      }
      analytics_sales_report: {
        Args: {
          p_bucket?: string
          p_channels: string[]
          p_from: string
          p_to: string
        }
        Returns: Json
      }
      apply_sandbox_payment: {
        Args: {
          external_id: string
          observed_status: string
          transaction_id: string
          verified_amount: number
        }
        Returns: string
      }
      apply_sandbox_payment_notification: {
        Args: {
          external_id: string
          observed_status: string
          transaction_id: string
          verified_amount: number
        }
        Returns: string
      }
      change_cod_order: {
        Args: { operation: string; target: string; tracking?: string }
        Returns: string
      }
      change_product_stock_mode: {
        Args: {
          expected_revision: number
          product: string
          target_mode: string
          target_size_stock: Json
        }
        Returns: number
      }
      claim_sandbox_reconciliation: {
        Args: { batch_size?: number }
        Returns: {
          external_id: string
        }[]
      }
      claim_sandbox_snap: {
        Args: { attempt_key: string; buyer: string; target: string }
        Returns: Json
      }
      create_reserved_order: {
        Args: {
          address: Json
          buyer: string
          expires_at: string
          fingerprint: string
          items: Json
          method: string
          request_id: string
          shipping: Json
        }
        Returns: string
      }
      finish_sandbox_snap: {
        Args: { external_id: string; token: string }
        Returns: boolean
      }
      get_admin_stock: {
        Args: { product: string }
        Returns: {
          available: number
          held: number
          physical: number
          revision: number
          size: string
          stock_mode: string
        }[]
      }
      get_catalog_availability: {
        Args: { product: string }
        Returns: {
          available: number
          size: string
        }[]
      }
      import_marketplace_atomic: {
        Args: {
          p_channel: string
          p_file_name: string
          p_file_size: number
          p_orders: Json
          p_request_id: string
          p_rows: number
          p_skipped: number
        }
        Returns: Json
      }
      import_marketplace_chunk: {
        Args: { p_batch_id: string; p_finish: boolean; p_orders: Json }
        Returns: Json
      }
      import_marketplace_chunk_v2: {
        Args: { p_batch_id: string; p_finish: boolean; p_orders: Json }
        Returns: Json
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_published_article_media: {
        Args: { object_path: string }
        Returns: boolean
      }
      list_admin_orders: {
        Args: { page_limit?: number; page_offset?: number }
        Returns: Json[]
      }
      list_admin_products: { Args: Record<PropertyKey, never>; Returns: Json[] }
      list_expired_unstarted_orders: {
        Args: { batch_size?: number }
        Returns: {
          order_id: string
        }[]
      }
      lock_order_for_stock: {
        Args: { target: string }
        Returns: {
          allocation_state: string
          cancel_reason: string | null
          charged_weight_grams: number
          cod_fee: number
          cod_verified_at: string | null
          completed_at: string | null
          courier: string
          created_at: string
          customer_address: string
          customer_email: string | null
          customer_name: string
          customer_phone: string
          destination_key: string
          fulfillment_status: string
          hold_expires_at: string
          id: string
          notes: string | null
          origin_key: string
          paid_at: string | null
          payment_method: string
          payment_status: string
          quote_expires_at: string
          quote_reference: string
          request_fingerprint: string
          request_key: string
          return_window_ends_at: string | null
          review_reason: string | null
          shipped_at: string | null
          shipping_cost: number
          shipping_eta: string | null
          shipping_provider: string
          shipping_service: string
          status: string | null
          stock_committed_at: string | null
          stock_released_at: string | null
          stock_restocked_at: string | null
          subtotal: number
          total_amount: number
          tracking_number: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      lock_stock_products: { Args: { ids: string[] }; Returns: undefined }
      marketplace_existing_orders: {
        Args: { p_channel: string; p_ids: string[] }
        Returns: {
          batch_status: string
          external_order_id: string
        }[]
      }
      marketplace_summary: {
        Args: { p_channel?: string; p_from?: string; p_until?: string }
        Returns: Json
      }
      release_expired_unstarted_order: {
        Args: { target: string }
        Returns: boolean
      }
      save_admin_product: {
        Args: { fields: Json; size_balances?: Json; target: string }
        Returns: string
      }
      start_payment_attempt: {
        Args: {
          attempt: string
          channel: string
          owner_id: string
          target: string
        }
        Returns: {
          amount: number
          applied_at: string | null
          attempt_key: string
          check_attempts: number
          created_at: string
          environment: string
          external_order_id: string
          id: string
          last_verified_at: string | null
          last_verified_notification_at: string | null
          method: string
          next_check_at: string
          order_id: string
          provider: string
          provider_expires_at: string | null
          provider_status: string | null
          provider_transaction_id: string | null
          refund_amount: number
          refunded_at: string | null
          review_reason: string | null
          settled_at: string | null
          snap_requested_at: string | null
          snap_token: string | null
          status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "payment_attempts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      stock_held: {
        Args: { product: string; shoe_size: string }
        Returns: number
      }
      update_physical_stock: {
        Args: { direction: number; target: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
