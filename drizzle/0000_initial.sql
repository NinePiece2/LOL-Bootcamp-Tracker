CREATE TYPE "public"."BootcamperRole" AS ENUM('pro', 'streamer', 'rookie');--> statement-breakpoint
CREATE TYPE "public"."BootcamperStatus" AS ENUM('idle', 'in_game');--> statement-breakpoint
CREATE TYPE "public"."GameStatus" AS ENUM('live', 'in_progress', 'completed');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text
);
--> statement-breakpoint
CREATE TABLE "bootcampers" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"riot_id" text,
	"summoner_name" text NOT NULL,
	"summoner_id" text,
	"puuid" text NOT NULL,
	"region" text NOT NULL,
	"twitch_login" text,
	"twitch_user_id" text,
	"twitch_profile_image" "bytea",
	"role" "BootcamperRole",
	"start_date" date NOT NULL,
	"planned_end_date" date NOT NULL,
	"actual_end_date" date,
	"status" "BootcamperStatus" DEFAULT 'idle' NOT NULL,
	"last_game_id" text,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"name" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"user_id" text,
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
	"linked_to_default_id" text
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
	"started_at" timestamp (3) NOT NULL,
	"ended_at" timestamp (3),
	"status" "GameStatus" NOT NULL,
	"match_data" jsonb
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"session_token" text NOT NULL,
	"user_id" text NOT NULL,
	"expires" timestamp (3) NOT NULL,
	CONSTRAINT "sessions_session_token_unique" UNIQUE("session_token")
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
	"password" text NOT NULL,
	"name" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) DEFAULT now() NOT NULL,
	"username" text NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bootcampers" ADD CONSTRAINT "bootcampers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bootcampers" ADD CONSTRAINT "bootcampers_linked_to_default_id_bootcampers_id_fk" FOREIGN KEY ("linked_to_default_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "twitch_streams" ADD CONSTRAINT "twitch_streams_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bootcampers" ADD CONSTRAINT "user_bootcampers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_bootcampers" ADD CONSTRAINT "user_bootcampers_bootcamper_id_bootcampers_id_fk" FOREIGN KEY ("bootcamper_id") REFERENCES "public"."bootcampers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_layouts" ADD CONSTRAINT "user_layouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_provider_provider_account_id_key" ON "accounts" USING btree ("provider","provider_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bootcampers_puuid_user_id_key" ON "bootcampers" USING btree ("puuid","user_id");--> statement-breakpoint
CREATE INDEX "champion_playrates_champion_id_idx" ON "champion_playrates" USING btree ("champion_id");--> statement-breakpoint
CREATE UNIQUE INDEX "games_riot_game_id_bootcamper_id_key" ON "games" USING btree ("riot_game_id","bootcamper_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_bootcampers_user_id_bootcamper_id_key" ON "user_bootcampers" USING btree ("user_id","bootcamper_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_ci_key" ON "users" USING btree (lower("username"));