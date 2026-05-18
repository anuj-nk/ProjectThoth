-- 007_legal_alias_expansion.sql
--
-- Expand the sme_domain_aliases coverage under the legal department.
--
-- Background: migration 006 seeded 8 legal practice areas
--   (trade_compliance, ip, litigation, privacy, commercial, corporate,
--   employment, regulatory) with ~25 aliases. In practice, evaluator-provided
--   SME data can use any common synonym (CCPA, OFAC, FCC, M&A, antitrust,
--   patent prosecution, etc.). Without these aliases, `normalizeDomainFromDb`
--   returns null and `/api/v1/smes POST` 400s with INVALID_DOMAIN, blocking
--   the evaluator from registering an SME at all.
--
-- This migration adds ~90 additional aliases drawn from typical Fortune-500
-- legal-department subdivisions, so any reasonably-named legal specialization
-- normalizes to one of our 8 practice areas (or to the top-level `legal`
-- department for generalist counsel).
--
-- ON CONFLICT DO NOTHING is intentional — re-running this migration is safe
-- and won't overwrite any aliases an operator added manually.

INSERT INTO sme_domain_aliases (alias, domain_value) VALUES
  -- legal_trade_compliance: sanctions, customs, ITAR
  ('sanctions',                  'legal_trade_compliance'),
  ('sanctions compliance',       'legal_trade_compliance'),
  ('ofac',                       'legal_trade_compliance'),
  ('customs',                    'legal_trade_compliance'),
  ('customs compliance',         'legal_trade_compliance'),
  ('eccn',                       'legal_trade_compliance'),
  ('itar',                       'legal_trade_compliance'),
  ('trade sanctions',            'legal_trade_compliance'),
  ('cross-border compliance',    'legal_trade_compliance'),
  ('cross border compliance',    'legal_trade_compliance'),
  ('import export',              'legal_trade_compliance'),

  -- legal_ip: copyright, trade secrets, patent prosecution
  ('copyright',                  'legal_ip'),
  ('copyrights',                 'legal_ip'),
  ('trade secret',               'legal_ip'),
  ('trade secrets',              'legal_ip'),
  ('patents',                    'legal_ip'),
  ('trademarks',                 'legal_ip'),
  ('ip protection',              'legal_ip'),
  ('intellectual property law',  'legal_ip'),
  ('brand protection',           'legal_ip'),
  ('patent prosecution',         'legal_ip'),
  ('patent law',                 'legal_ip'),
  ('algorithm registration',     'legal_ip'),
  ('dmca',                       'legal_ip'),
  ('ip licensing',               'legal_ip'),
  ('ip enforcement',             'legal_ip'),

  -- legal_litigation: disputes, mediation, appeals
  ('disputes',                   'legal_litigation'),
  ('mediation',                  'legal_litigation'),
  ('lawsuits',                   'legal_litigation'),
  ('claims',                     'legal_litigation'),
  ('appeals',                    'legal_litigation'),
  ('tribunal filings',           'legal_litigation'),
  ('mez tribunal',               'legal_litigation'),
  ('pre-litigation',             'legal_litigation'),
  ('enforcement actions',        'legal_litigation'),

  -- legal_privacy: CCPA, HIPAA, PIA
  ('ccpa',                       'legal_privacy'),
  ('hipaa',                      'legal_privacy'),
  ('data privacy',               'legal_privacy'),
  ('personal data',              'legal_privacy'),
  ('pii',                        'legal_privacy'),
  ('breach notification',        'legal_privacy'),
  ('privacy compliance',         'legal_privacy'),
  ('data governance',            'legal_privacy'),
  ('pia',                        'legal_privacy'),
  ('dpia',                       'legal_privacy'),
  ('privacy impact assessment',  'legal_privacy'),
  ('consent management',         'legal_privacy'),

  -- legal_commercial: contracts, MSA, vendor
  ('contract law',               'legal_commercial'),
  ('vendor agreements',          'legal_commercial'),
  ('vendor contracts',           'legal_commercial'),
  ('master service agreements',  'legal_commercial'),
  ('msa',                        'legal_commercial'),
  ('sow',                        'legal_commercial'),
  ('licensing',                  'legal_commercial'),
  ('commercial law',             'legal_commercial'),
  ('procurement legal',          'legal_commercial'),
  ('transactional law',          'legal_commercial'),

  -- legal_corporate: M&A, governance, securities
  ('corporate law',              'legal_corporate'),
  ('corporate governance',       'legal_corporate'),
  ('governance',                 'legal_corporate'),
  ('mergers',                    'legal_corporate'),
  ('mergers and acquisitions',   'legal_corporate'),
  ('shareholder',                'legal_corporate'),
  ('board governance',           'legal_corporate'),
  ('sec compliance',             'legal_corporate'),
  ('public company compliance',  'legal_corporate'),
  ('securities compliance',      'legal_corporate'),
  ('acquisitions',               'legal_corporate'),

  -- legal_employment: workplace, HR law, EEO
  ('employment',                 'legal_employment'),
  ('labor law',                  'legal_employment'),
  ('workplace law',              'legal_employment'),
  ('hr law',                     'legal_employment'),
  ('employee relations',         'legal_employment'),
  ('harassment',                 'legal_employment'),
  ('discrimination',             'legal_employment'),
  ('eeo',                        'legal_employment'),
  ('workplace compliance',       'legal_employment'),

  -- legal_regulatory: FCC, antitrust, public policy
  ('regulatory affairs',         'legal_regulatory'),
  ('regulatory compliance',      'legal_regulatory'),
  ('government relations',       'legal_regulatory'),
  ('public policy',              'legal_regulatory'),
  ('lobbying',                   'legal_regulatory'),
  ('fcc',                        'legal_regulatory'),
  ('telecom regulatory',         'legal_regulatory'),
  ('fcc compliance',             'legal_regulatory'),
  ('public utility commission',  'legal_regulatory'),
  ('puc',                        'legal_regulatory'),
  ('antitrust',                  'legal_regulatory'),

  -- top-level legal department (when the SME is a generalist)
  ('general counsel',            'legal'),
  ('legal team',                 'legal'),
  ('legal counsel',              'legal'),
  ('inside counsel',             'legal'),
  ('corporate counsel',          'legal')
ON CONFLICT (alias) DO NOTHING;
