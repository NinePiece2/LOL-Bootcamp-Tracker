CREATE TYPE "public"."BootcamperRole" AS ENUM('pro', 'streamer', 'rookie');--> statement-breakpoint
CREATE TYPE "public"."BootcamperStatus" AS ENUM('idle', 'in_game');--> statement-breakpoint
CREATE TYPE "public"."GameStatus" AS ENUM('live', 'in_progress', 'completed');--> statement-breakpoint
CREATE TABLE "auth_accounts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp (3),
	"refresh_token_expires_at" timestamp (3),
	"scope" text,
	"password" text,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"expires_at" timestamp (3) NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "auth_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "auth_verifications" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp (3) NOT NULL,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bootcampers" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"twitch_login" text,
	"twitch_user_id" text,
	"twitch_profile_image" "bytea",
	"role" "BootcamperRole",
	"start_date" date NOT NULL,
	"planned_end_date" date,
	"actual_end_date" date,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"name" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"user_id" text
);
--> statement-breakpoint
CREATE TABLE "champion_playrates" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"champion_id" integer NOT NULL,
	"champion_name" text,
	"top_rate" double precision DEFAULT 0 NOT NULL,
	"jungle_rate" double precision DEFAULT 0 NOT NULL,
	"mid_rate" double precision DEFAULT 0 NOT NULL,
	"adc_rate" double precision DEFAULT 0 NOT NULL,
	"support_rate" double precision DEFAULT 0 NOT NULL,
	"patch" text NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "champion_playrates_champion_id_unique" UNIQUE("champion_id")
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"riot_game_id" text NOT NULL,
	"bootcamper_id" text NOT NULL,
	"account_id" text NOT NULL,
	"started_at" timestamp (3) NOT NULL,
	"ended_at" timestamp (3),
	"status" "GameStatus" NOT NULL,
	"match_data" jsonb
);
--> statement-breakpoint
CREATE TABLE "riot_accounts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"bootcamper_id" text NOT NULL,
	"puuid" text NOT NULL,
	"region" text NOT NULL,
	"riot_id" text,
	"summoner_name" text NOT NULL,
	"summoner_id" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"status" "BootcamperStatus" DEFAULT 'idle' NOT NULL,
	"last_game_id" text,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"peak_solo_tier" text,
	"peak_solo_rank" text,
	"peak_solo_lp" integer,
	"peak_flex_tier" text,
	"peak_flex_rank" text,
	"peak_flex_lp" integer,
	"peak_updated_at" timestamp (3),
	"current_solo_tier" text,
	"current_solo_rank" text,
	"current_solo_lp" integer,
	"current_solo_wins" integer,
	"current_solo_losses" integer,
	"current_flex_tier" text,
	"current_flex_rank" text,
	"current_flex_lp" integer,
	"current_flex_wins" integer,
	"current_flex_losses" integer,
	"rank_updated_at" timestamp (3),
	"current_solo_ladder_position" integer,
	"current_flex_ladder_position" integer,
	"peak_solo_ladder_position" integer,
	"peak_flex_ladder_position" integer
);
--> statement-breakpoint
CREATE TABLE "team_members" (
	"team_id" text NOT NULL,
	"bootcamper_id" text NOT NULL,
	CONSTRAINT "team_members_team_id_bootcamper_id_pk" PRIMARY KEY("team_id","bootcamper_id")
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "twitch_streams" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"bootcamper_id" text NOT NULL,
	"twitch_user_id" text NOT NULL,
	"stream_url" text NOT NULL,
	"live" boolean DEFAULT false NOT NULL,
	"title" text,
	"started_at" timestamp (3),
	"ended_at" timestamp (3),
	"last_checked" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_bootcampers" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"user_id" text NOT NULL,
	"bootcamper_id" text NOT NULL,
	"name_override" text,
	"start_date" timestamp (3) NOT NULL,
	"planned_end_date" timestamp (3),
	"created_at" timestamp (3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_layouts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"user_id" text NOT NULL,
	"layout" jsonb NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "user_layouts_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"username" text NOT NULL,
	"display_username" text,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "worker_outbox" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"run_after" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_accounts" ADD CONSTRAINT "auth_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bootcampers" ADD CONSTRAINT "bootcampers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_account_id_riot_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."riot_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "riot_accounts" ADD CONSTRAINT "riot_accounts_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "twitch_streams" ADD CONSTRAINT "twitch_streams_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bootcampers" ADD CONSTRAINT "user_bootcampers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bootcampers" ADD CONSTRAINT "user_bootcampers_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_layouts" ADD CONSTRAINT "user_layouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_accounts_provider_account_key" ON "auth_accounts" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "auth_accounts_user_id_idx" ON "auth_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_id_idx" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_verifications_identifier_idx" ON "auth_verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "champion_playrates_champion_id_idx" ON "champion_playrates" USING btree ("champion_id");--> statement-breakpoint
CREATE UNIQUE INDEX "games_riot_game_id_account_id_key" ON "games" USING btree ("riot_game_id","account_id");--> statement-breakpoint
CREATE INDEX "games_bootcamper_id_idx" ON "games" USING btree ("bootcamper_id");--> statement-breakpoint
CREATE UNIQUE INDEX "riot_accounts_bootcamper_id_puuid_key" ON "riot_accounts" USING btree ("bootcamper_id","puuid");--> statement-breakpoint
CREATE INDEX "riot_accounts_puuid_idx" ON "riot_accounts" USING btree ("puuid");--> statement-breakpoint
CREATE UNIQUE INDEX "user_bootcampers_user_id_bootcamper_id_key" ON "user_bootcampers" USING btree ("user_id","bootcamper_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_ci_key" ON "users" USING btree (lower("username"));