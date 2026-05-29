ALTER TABLE "traffic_segments" ALTER COLUMN "aadt" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "traffic_segments" ALTER COLUMN "aadt_year" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "traffic_segments" ADD COLUMN "road_class" text;