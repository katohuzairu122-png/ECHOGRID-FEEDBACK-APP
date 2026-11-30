CREATE UNIQUE INDEX "b2b_research_requests_version_report_uq" ON "b2b_research_requests" USING btree ("survey_version_id") WHERE "b2b_research_requests"."report_json" IS NOT NULL;
