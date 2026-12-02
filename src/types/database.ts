/**
 * Supabase Database types.
 * Generate with Supabase MCP generate_typescript_types, or define manually until schema is applied.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type CategoryType = "expense" | "asset" | "income";
export type BudgetPeriod = "monthly" | "yearly";
export type StockMarket = "KR" | "US";
/** manual: 직접 입력, account: 입출금 계좌, savings: 저축 계좌, card: 신용카드 (account·savings·card는 기록에서 자동 계산) */
export type AssetKind = "manual" | "account" | "savings" | "card";
export type TransferSource = "manual" | "card_auto";
/** 연동하는 증권사 */
export type BrokerId = "nh" | "toss";
export type HoldingSource = "manual" | BrokerId;

export interface Database {
  public: {
    Tables: {
      categories: {
        Row: {
          id: string;
          name: string;
          type: CategoryType;
          user_id: string;
        };
        Insert: {
          id?: string;
          name: string;
          type: CategoryType;
          /** 생략하면 DB 기본값 auth.uid() */
          user_id?: string;
        };
        Update: {
          id?: string;
          name?: string;
          type?: CategoryType;
          user_id?: string;
        };
      };
      expenses: {
        Row: {
          id: string;
          category_id: string;
          budget_id: string | null;
          amount: number;
          occurred_at: string;
          memo: string | null;
          created_at: string;
          user_id: string | null;
          recurrence_frequency: "none" | "weekly" | "monthly" | null;
          recurrence_interval: number;
          next_occurrence: string | null;
          asset_id: string | null;
        };
        Insert: {
          id?: string;
          category_id: string;
          budget_id?: string | null;
          amount: number;
          occurred_at: string;
          memo?: string | null;
          created_at?: string;
          user_id?: string | null;
          recurrence_frequency?: "none" | "weekly" | "monthly" | null;
          recurrence_interval?: number;
          next_occurrence?: string | null;
          asset_id?: string | null;
        };
        Update: {
          id?: string;
          category_id?: string;
          budget_id?: string | null;
          amount?: number;
          occurred_at?: string;
          memo?: string | null;
          created_at?: string;
          user_id?: string | null;
          recurrence_frequency?: "none" | "weekly" | "monthly" | null;
          recurrence_interval?: number;
          next_occurrence?: string | null;
          asset_id?: string | null;
        };
      };
      budgets: {
        Row: {
          id: string;
          category_id: string;
          amount: number;
          period: BudgetPeriod;
          period_start: string;
          user_id: string | null;
        };
        Insert: {
          id?: string;
          category_id: string;
          amount: number;
          period: BudgetPeriod;
          period_start: string;
          user_id?: string | null;
        };
        Update: {
          id?: string;
          category_id?: string;
          amount?: number;
          period?: BudgetPeriod;
          period_start?: string;
          user_id?: string | null;
        };
      };
      assets: {
        Row: {
          id: string;
          category_id: string | null;
          amount: number;
          name: string;
          updated_at: string;
          user_id: string | null;
          kind: AssetKind;
          pay_account_id: string | null;
          billing_day: number | null;
          cycle_end_day: number | null;
          cycle_end_month_offset: number | null;
          /** 저축 계좌 전용: 연결한 저축 목표 */
          savings_goal_id: string | null;
          /** 증권사 예수금 자산이면 nh·toss (동기화 때 금액을 덮어씀) */
          broker_source: BrokerId | null;
          broker_account: string | null;
        };
        Insert: {
          id?: string;
          category_id?: string | null;
          amount: number;
          name: string;
          updated_at?: string;
          user_id?: string | null;
          kind?: AssetKind;
          pay_account_id?: string | null;
          billing_day?: number | null;
          cycle_end_day?: number | null;
          cycle_end_month_offset?: number | null;
          savings_goal_id?: string | null;
          broker_source?: BrokerId | null;
          broker_account?: string | null;
        };
        Update: {
          id?: string;
          category_id?: string | null;
          amount?: number;
          name?: string;
          updated_at?: string;
          user_id?: string | null;
          kind?: AssetKind;
          pay_account_id?: string | null;
          billing_day?: number | null;
          cycle_end_day?: number | null;
          cycle_end_month_offset?: number | null;
          savings_goal_id?: string | null;
          broker_source?: BrokerId | null;
          broker_account?: string | null;
        };
      };
      transfers: {
        Row: {
          id: string;
          user_id: string;
          from_asset_id: string;
          to_asset_id: string;
          amount: number;
          occurred_at: string;
          memo: string | null;
          source: TransferSource;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          from_asset_id: string;
          to_asset_id: string;
          amount: number;
          occurred_at: string;
          memo?: string | null;
          source?: TransferSource;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          from_asset_id?: string;
          to_asset_id?: string;
          amount?: number;
          occurred_at?: string;
          memo?: string | null;
          source?: TransferSource;
          created_at?: string;
        };
      };
      incomes: {
        Row: {
          id: string;
          category_id: string;
          amount: number;
          occurred_at: string;
          memo: string | null;
          created_at: string;
          user_id: string | null;
          recurrence_frequency: "none" | "weekly" | "monthly" | null;
          recurrence_interval: number;
          next_occurrence: string | null;
          asset_id: string | null;
        };
        Insert: {
          id?: string;
          category_id: string;
          amount: number;
          occurred_at: string;
          memo?: string | null;
          created_at?: string;
          user_id?: string | null;
          recurrence_frequency?: "none" | "weekly" | "monthly" | null;
          recurrence_interval?: number;
          next_occurrence?: string | null;
          asset_id?: string | null;
        };
        Update: {
          id?: string;
          category_id?: string;
          amount?: number;
          occurred_at?: string;
          memo?: string | null;
          created_at?: string;
          user_id?: string | null;
          recurrence_frequency?: "none" | "weekly" | "monthly" | null;
          recurrence_interval?: number;
          next_occurrence?: string | null;
          asset_id?: string | null;
        };
      };
      savings_goals: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          target_amount: number;
          current_amount: number;
          target_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          target_amount: number;
          current_amount?: number;
          target_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          target_amount?: number;
          current_amount?: number;
          target_date?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      stock_transactions: {
        Row: {
          id: string;
          user_id: string;
          symbol: string;
          market: StockMarket;
          side: "buy" | "sell";
          quantity: number;
          price: number;
          occurred_at: string;
          memo: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          symbol: string;
          market: StockMarket;
          side: "buy" | "sell";
          quantity: number;
          price: number;
          occurred_at: string;
          memo?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          symbol?: string;
          market?: StockMarket;
          side?: "buy" | "sell";
          quantity?: number;
          price?: number;
          occurred_at?: string;
          memo?: string | null;
          created_at?: string;
        };
      };
      portfolio_targets: {
        Row: {
          id: string;
          user_id: string;
          symbol: string;
          market: StockMarket;
          target_pct: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          symbol: string;
          market: StockMarket;
          target_pct: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          symbol?: string;
          market?: StockMarket;
          target_pct?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      stock_holdings: {
        Row: {
          id: string;
          user_id: string;
          symbol: string;
          market: StockMarket;
          name: string | null;
          quantity: number;
          average_buy_price: number;
          memo: string | null;
          updated_at: string;
          exchange?: string | null;
          /** manual: 직접 입력, nh·toss: 증권사에서 가져옴 */
          source: HoldingSource;
          /** 증권사 계좌번호 뒤 4자리 */
          broker_account: string | null;
          synced_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          symbol: string;
          market: StockMarket;
          name?: string | null;
          quantity: number;
          average_buy_price: number;
          memo?: string | null;
          updated_at?: string;
          exchange?: string | null;
          source?: HoldingSource;
          broker_account?: string | null;
          synced_at?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          symbol?: string;
          market?: StockMarket;
          name?: string | null;
          quantity?: number;
          average_buy_price?: number;
          memo?: string | null;
          updated_at?: string;
          exchange?: string | null;
          source?: HoldingSource;
          broker_account?: string | null;
          synced_at?: string | null;
        };
      };
    };
    Views: {
      asset_balances: {
        Row: {
          asset_id: string;
          kind: AssetKind;
          /** 계좌·직접 입력은 잔액, 카드는 갚을 돈(양수) */
          balance: number;
          pending_count: number;
          next_billing_date: string | null;
          next_billing_amount: number | null;
        };
      };
    };
    Functions: Record<string, never>;
    Enums: Record<string, never>;
  };
}

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
export type Insertable<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Insert"];
export type Updatable<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Update"];
