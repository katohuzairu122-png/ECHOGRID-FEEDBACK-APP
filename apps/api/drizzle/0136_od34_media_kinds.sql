ALTER TABLE "business_assets" DROP CONSTRAINT "business_assets_kind_check";--> statement-breakpoint
ALTER TABLE "business_assets" DROP CONSTRAINT "business_assets_size_check";--> statement-breakpoint
ALTER TABLE "business_assets" ADD CONSTRAINT "business_assets_kind_check" CHECK ("business_assets"."kind" IN ('card_logo', 'card_stamp', 'card_background', 'profile_logo', 'profile_cover', 'reward_image', 'illustration'));--> statement-breakpoint
ALTER TABLE "business_assets" ADD CONSTRAINT "business_assets_size_check" CHECK ("business_assets"."byte_size" BETWEEN 1 AND 5242880);