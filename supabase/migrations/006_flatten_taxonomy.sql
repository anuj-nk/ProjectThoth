-- 006_flatten_taxonomy.sql
--
-- Phase 1 of the taxonomy redesign: flatten the 3-layer department / practice-area /
-- topic hierarchy down to a single layer of 10 well-known departments. The 3-layer
-- structure was over-engineered relative to the benchmark spec (specialization is
-- a free-form string) and was hurting UX clarity.
--
-- After this migration:
--   • 10 active departments (parent_value IS NULL, active = true)
--   • All practice_area rows kept in the table for reference, but marked inactive
--   • All 188 aliases re-routed to parent department (was → practice_area)
--   • network_technology split into product_engineering + it_security
--   • food_safety (auto-created during ensureDomainExists test) deleted
--   • All existing SME profiles + dependent data cleared (testing reset)
--
-- The catch-all `topic` dimension introduced in Phase 2 (migration 007) will live
-- alongside the per-department dimensions (practice_area, business_action, jurisdiction,
-- audience for legal; topic, jurisdiction, audience for others). This migration does
-- NOT yet touch sme_profiles.topics — that happens in 007.

BEGIN;

-- ============================================
-- 1. Rename labels on existing 6 departments
-- ============================================

UPDATE sme_domains SET label = 'Legal & Compliance'             WHERE value = 'legal';
UPDATE sme_domains SET label = 'Human Resources & People'       WHERE value = 'people_talent';
UPDATE sme_domains SET label = 'Finance & Accounting'           WHERE value = 'finance_operations';
UPDATE sme_domains SET label = 'Sales & Business Development'   WHERE value = 'business_markets';
UPDATE sme_domains SET label = 'Marketing & Brand'              WHERE value = 'consumer_markets';
UPDATE sme_domains SET label = 'Customer Success & Support'     WHERE value = 'customer_experience';

-- ============================================
-- 2. Add 4 new departments
-- ============================================

INSERT INTO sme_domains (value, label, category, parent_value, active) VALUES
  ('product_engineering', 'Product & Engineering',      'department', NULL, true),
  ('it_security',         'IT & Security',              'department', NULL, true),
  ('facilities',          'Facilities & Workplace',     'department', NULL, true),
  ('general',             'General / Cross-functional', 'department', NULL, true)
ON CONFLICT (value) DO NOTHING;

-- ============================================
-- 3. Split network_technology — reparent nt_* practice areas
-- ============================================

UPDATE sme_domains
SET parent_value = 'product_engineering'
WHERE value IN ('nt_software_cloud', 'nt_data_analytics', 'nt_wireless');

UPDATE sme_domains
SET parent_value = 'it_security'
WHERE value IN ('nt_cybersecurity', 'nt_operations');

-- ============================================
-- 4. Re-route ALL aliases that point to practice areas → their parent department.
--    This must happen BEFORE we mark practice areas inactive, otherwise the
--    normalize lookup will skip them and aliases will dangle.
-- ============================================

UPDATE sme_domain_aliases a
SET domain_value = d.parent_value
FROM sme_domains d
WHERE a.domain_value = d.value
  AND d.parent_value IS NOT NULL;

-- ============================================
-- 5. Migrate sme_topics.domain references from practice_area to parent department.
--    sme_topics rows that were tied to a practice_area now belong to the parent department.
-- ============================================

UPDATE sme_topics t
SET domain = d.parent_value
FROM sme_domains d
WHERE t.domain = d.value
  AND d.parent_value IS NOT NULL;

-- ============================================
-- 6. Mark all practice_area rows inactive (UI dropdown reads active=true)
-- ============================================

UPDATE sme_domains
SET active = false
WHERE parent_value IS NOT NULL;

-- ============================================
-- 7. Deactivate / clean up obsolete rows
-- ============================================

-- The old network_technology department is replaced by product_engineering + it_security
UPDATE sme_domains SET active = false WHERE value = 'network_technology';

-- food_safety was created by ensureDomainExists during testing
DELETE FROM sme_domains WHERE value = 'food_safety';

-- ============================================
-- 8. Clean slate: delete all SME data + dependent rows.
--    Order matters because of FK constraints (knowledge_entries.sme_id → sme_profiles).
-- ============================================

DELETE FROM knowledge_entries;
DELETE FROM interview_sessions;
DELETE FROM raw_transcripts;
DELETE FROM sme_profiles;

-- ============================================
-- 9. Self-aliasing — register each department's label (and variants) as aliases
--    pointing to itself. Without this, sending the display label as
--    `specialization` (e.g. "Legal & Compliance") fails normalize lookup
--    (which only checks the `value` column + `sme_domain_aliases.alias`)
--    and ensureDomainExists silently auto-creates a duplicate department
--    like `legal_compliance` — the exact bug discovered during Phase-1 testing.
--
--    Three alias variants per department:
--      a) lower-cased label                  e.g. "legal & compliance"
--      b) normalized label (no punctuation)  e.g. "legal and compliance"
--      c) the snake_case value with spaces   e.g. "legal" / "product engineering"
-- ============================================

INSERT INTO sme_domain_aliases (alias, domain_value)
SELECT
  lower(label) AS alias,
  value AS domain_value
FROM sme_domains
WHERE parent_value IS NULL AND active = true
ON CONFLICT (alias) DO NOTHING;

INSERT INTO sme_domain_aliases (alias, domain_value)
SELECT
  regexp_replace(lower(label), '[^a-z0-9\s]+', ' ', 'g') AS alias,
  value AS domain_value
FROM sme_domains
WHERE parent_value IS NULL AND active = true
ON CONFLICT (alias) DO NOTHING;

INSERT INTO sme_domain_aliases (alias, domain_value)
SELECT
  replace(value, '_', ' ') AS alias,
  value AS domain_value
FROM sme_domains
WHERE parent_value IS NULL AND active = true
ON CONFLICT (alias) DO NOTHING;

COMMIT;

-- ============================================
-- POST-CONDITIONS (verification queries — run these manually to confirm)
-- ============================================
-- SELECT value, label FROM sme_domains WHERE parent_value IS NULL AND active = true ORDER BY value;
--   Expected: 10 rows (legal, people_talent, finance_operations, product_engineering,
--             it_security, facilities, business_markets, consumer_markets,
--             customer_experience, general)
--
-- SELECT count(*) FROM sme_domain_aliases a
--   LEFT JOIN sme_domains d ON a.domain_value = d.value
--   WHERE d.parent_value IS NOT NULL;
--   Expected: 0 (every alias now points to a department, not a practice area)
--
-- SELECT count(*) FROM sme_profiles;
--   Expected: 0 (clean slate)
