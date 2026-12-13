#!/bin/sh
# Runs the database tests against a scratch Postgres 15+ (local or in Docker): tests/sql/run.sh [psql connection args]
# The fixture plan is passed to psql as text, so the server does not need to see this folder.
set -e
cd "$(dirname "$0")"
# A fresh Docker Postgres restarts once while it initialises: wait until it answers 3 times in a row (up to 60 s).
ok=0
for i in $(seq 1 60); do
  if psql "$@" -q -tAc "select 1" postgres >/dev/null 2>&1; then ok=$((ok + 1)); [ $ok -ge 3 ] && break; else ok=0; fi
  sleep 1
done
[ $ok -ge 3 ] || { echo "Postgres did not answer within 60 s" >&2; exit 1; }
DB="supra_test_$$"
psql "$@" -q -c "create database $DB" postgres
trap 'psql "$@" -q -c "drop database $DB" postgres' EXIT
for f in 00_supabase_stub.sql ../../supabase/schema.sql 10_seed_pre.sql ../../supabase/002_guest_lookup.sql ../../supabase/003_public_looks.sql ../../supabase/004_seat_choice.sql ../../supabase/005_table_people.sql 20_guest_lookup_test.sql 30_public_looks_test.sql 40_seat_choice_test.sql ../../supabase/006_share_lifecycle.sql ../../supabase/006_share_lifecycle.sql 50_share_lifecycle_test.sql ../../supabase/007_name_skeleton.sql 60_name_skeleton_test.sql ../../supabase/008_rsvp.sql ../../supabase/008_rsvp.sql 70_rsvp_test.sql ../../supabase/009_trash.sql ../../supabase/009_trash.sql 80_trash_test.sql ../../supabase/010_plan_version.sql ../../supabase/010_plan_version.sql 90_plan_version_test.sql ../../supabase/011_entitlements.sql ../../supabase/011_entitlements.sql 95_entitlements_test.sql ../../supabase/012_account.sql ../../supabase/012_account.sql 99_account_test.sql ../../supabase/013_versions.sql ../../supabase/013_versions.sql 100_versions_test.sql ../../supabase/014_hosts.sql ../../supabase/014_hosts.sql 110_hosts_test.sql ../../supabase/015_timetable.sql ../../supabase/015_timetable.sql 120_timetable_test.sql ../../supabase/016_answer_parts.sql ../../supabase/016_answer_parts.sql 130_answer_parts_test.sql ../../supabase/017_family_links.sql ../../supabase/017_family_links.sql 140_family_links_test.sql ../../supabase/018_plans_v2.sql ../../supabase/018_plans_v2.sql 150_plans_v2_test.sql ../../supabase/019_page_mark.sql ../../supabase/019_page_mark.sql 160_page_mark_test.sql ../../supabase/020_household_seats.sql ../../supabase/020_household_seats.sql 170_household_seats_test.sql ../../supabase/021_person_links.sql ../../supabase/021_person_links.sql 180_person_links_test.sql ../../supabase/022_guest_looks.sql ../../supabase/022_guest_looks.sql 190_guest_looks_test.sql ../../supabase/023_photos.sql ../../supabase/023_photos.sql 200_photos_test.sql ../../supabase/024_photo_purge.sql ../../supabase/024_photo_purge.sql 210_photo_purge_test.sql ../../supabase/025_photo_info.sql ../../supabase/025_photo_info.sql 220_photo_info_test.sql ../../supabase/026_album_share.sql ../../supabase/026_album_share.sql 230_album_share_test.sql ../../supabase/027_page_look.sql ../../supabase/027_page_look.sql 240_page_look_test.sql ../../supabase/028_page_intro.sql ../../supabase/028_page_intro.sql 250_page_intro_test.sql ../../supabase/029_one_free_restore.sql ../../supabase/029_one_free_restore.sql 260_one_free_restore_test.sql ../../supabase/030_payment_orders.sql ../../supabase/030_payment_orders.sql 270_payment_orders_test.sql ../../supabase/031_events_grant.sql ../../supabase/031_events_grant.sql 280_events_grant_test.sql ../../supabase/032_testing_all_features.sql ../../supabase/032_testing_all_features.sql 290_testing_all_features_test.sql; do
  [ -f "$f" ] || continue
  psql "$@" -q -v ON_ERROR_STOP=1 -v fixture="$(cat fixture-plan-sql.json)" -d "$DB" -f "$f"
done
echo "all database tests passed"
