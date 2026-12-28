"""v3.3 雲端額度（0022）：兩張表只給函式讀寫、網站只走會檢查額度的那個函式。行為在 supabase/tests/rls_test.sql 測。"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SQL = (ROOT / "supabase/migrations/0022_cloud_limits.sql").read_text(encoding="utf-8")
ADMIN = (ROOT / "supabase/migrations/0023_admin_no_limits.sql").read_text(encoding="utf-8")


def test_tables_and_helpers_are_closed():
    for t in ("cloud_settings", "cloud_runs"):
        assert f"alter table public.{t} enable row level security" in SQL
        assert f"revoke all on public.{t} from anon, authenticated" in SQL
    granted = SQL[SQL.index("grant execute"):]
    assert "cloud_usage" not in granted and "cloud_run_track" not in granted and "anon" not in granted
    for head in re.findall(r"create or replace function.*?as \$\$", SQL, re.S):
        assert "set search_path = public" in head


def test_the_server_can_only_start_through_the_limits():
    route = (ROOT / "web/app/api/analyse/route.ts").read_text(encoding="utf-8")
    assert '"start_cloud_job"' in route and "create_video_job" not in route


def test_usage_survives_a_deleted_match_and_two_clicks():
    table = re.search(r"create table public\.cloud_runs \((.*?)\n\);", SQL, re.S).group(1)
    assert "references" not in table
    start = SQL[SQL.index("function public.start_cloud_job"):]
    assert start.index("pg_advisory_xact_lock") < start.index("public.cloud_usage(lineage)")


def test_site_admin_skips_team_limits_only():
    """0023：網站管理員不看每隊的限制；總開關、整個網站的上限還是要看。"""
    start = ADMIN[ADMIN.index("function public.start_cloud_job"):ADMIN.index("function public.get_cloud_quota")]
    assert "boss boolean := public.is_admin()" in start and start.count("if not boss and") == 3
    assert "if not s.enabled then" in start and "if u.site_s + 7200 > s.site_month_s then" in start
    granted = ADMIN[ADMIN.index("grant execute"):]
    assert "cloud_usage" not in granted and "anon" not in granted
    for head in re.findall(r"create or replace function.*?as \$\$", ADMIN, re.S):
        assert "set search_path = public" in head
