-- ============================================
-- PROJECT THOTH — Migration 006
-- T-Mobile 3-Layer Practice Area Restructure
--
-- WIPES existing sme_domains / sme_topics / sme_domain_aliases /
-- sme_profiles / interview_sessions / knowledge_entries (CASCADE).
-- Re-seeds with 7 departments + ~35 practice areas + ~70 topics
-- modeled after a real-feeling T-Mobile org chart.
--
-- After this runs you MUST re-register all SMEs.
-- ============================================

BEGIN;

-- ────────────────────────────────────────────
-- 1. Schema: add parent_value column for the 2-layer
--    DEPARTMENT → PRACTICE AREA hierarchy. Topics stay
--    in sme_topics (3rd layer) linked to either dept or
--    practice area via sme_topics.domain FK.
-- ────────────────────────────────────────────
ALTER TABLE sme_domains ADD COLUMN IF NOT EXISTS parent_value TEXT;
ALTER TABLE sme_domains DROP CONSTRAINT IF EXISTS sme_domains_parent_value_fk;
ALTER TABLE sme_domains
  ADD CONSTRAINT sme_domains_parent_value_fk
    FOREIGN KEY (parent_value) REFERENCES sme_domains(value) ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED;

-- ────────────────────────────────────────────
-- 2. Wipe all existing data (test data only)
-- ────────────────────────────────────────────
TRUNCATE TABLE
  sme_topics,
  sme_domain_aliases,
  sme_domains
RESTART IDENTITY CASCADE;
-- ^ CASCADE also clears sme_profiles, interview_sessions,
--   knowledge_entries, raw_transcripts, sme_materials.

-- ────────────────────────────────────────────
-- 3. Layer 1: DEPARTMENTS (7)
-- ────────────────────────────────────────────
INSERT INTO sme_domains (value, label, category, parent_value, active) VALUES
  ('legal',                'Legal & Regulatory',            'department', NULL, true),
  ('network_technology',   'Network & Technology',          'department', NULL, true),
  ('consumer_markets',     'Consumer Markets',              'department', NULL, true),
  ('business_markets',     'Business Markets',              'department', NULL, true),
  ('customer_experience',  'Customer Experience',           'department', NULL, true),
  ('finance_operations',   'Finance & Operations',          'department', NULL, true),
  ('people_talent',        'People & Talent',               'department', NULL, true);

-- ────────────────────────────────────────────
-- 4. Layer 2: PRACTICE AREAS (~35)
-- ────────────────────────────────────────────
INSERT INTO sme_domains (value, label, category, parent_value, active) VALUES
  -- Legal (8)
  ('legal_trade_compliance',    'Trade Compliance & Export Control',  'practice_area', 'legal', true),
  ('legal_ip',                  'Intellectual Property',              'practice_area', 'legal', true),
  ('legal_litigation',          'Litigation & Dispute Resolution',    'practice_area', 'legal', true),
  ('legal_privacy',             'Privacy & Data Protection',          'practice_area', 'legal', true),
  ('legal_commercial',          'Commercial Contracts',               'practice_area', 'legal', true),
  ('legal_employment',          'Employment Law',                     'practice_area', 'legal', true),
  ('legal_regulatory',          'Regulatory & Government Affairs',    'practice_area', 'legal', true),
  ('legal_corporate',           'Corporate / M&A / Securities',       'practice_area', 'legal', true),

  -- Network & Technology (5)
  ('nt_wireless',               'Wireless Engineering',               'practice_area', 'network_technology', true),
  ('nt_operations',             'Network Operations',                 'practice_area', 'network_technology', true),
  ('nt_cybersecurity',          'Cybersecurity',                      'practice_area', 'network_technology', true),
  ('nt_data_analytics',         'Data & Analytics',                   'practice_area', 'network_technology', true),
  ('nt_software_cloud',         'Software & Cloud',                   'practice_area', 'network_technology', true),

  -- Consumer Markets (5)
  ('cm_brand',                  'Brand & Creative',                   'practice_area', 'consumer_markets', true),
  ('cm_digital_marketing',      'Digital Marketing',                  'practice_area', 'consumer_markets', true),
  ('cm_consumer_sales',         'Consumer Sales',                     'practice_area', 'consumer_markets', true),
  ('cm_retail_operations',      'Retail Operations',                  'practice_area', 'consumer_markets', true),
  ('cm_pr_communications',      'PR & Communications',                'practice_area', 'consumer_markets', true),

  -- Business Markets (3)
  ('bm_enterprise_sales',       'Enterprise Sales',                   'practice_area', 'business_markets', true),
  ('bm_partnerships',           'Partnerships & Alliances',           'practice_area', 'business_markets', true),
  ('bm_solutions_engineering',  'Solutions Engineering',              'practice_area', 'business_markets', true),

  -- Customer Experience (3)
  ('ce_consumer_care',          'Consumer Care',                      'practice_area', 'customer_experience', true),
  ('ce_business_care',          'Business Care',                      'practice_area', 'customer_experience', true),
  ('ce_technical_support',      'Technical Support',                  'practice_area', 'customer_experience', true),

  -- Finance & Operations (4)
  ('fo_accounting',             'Accounting',                         'practice_area', 'finance_operations', true),
  ('fo_fpa',                    'Financial Planning & Analysis',      'practice_area', 'finance_operations', true),
  ('fo_treasury',               'Treasury',                           'practice_area', 'finance_operations', true),
  ('fo_sox_compliance',         'SOX & Financial Compliance',         'practice_area', 'finance_operations', true),

  -- People & Talent (4)
  ('pt_recruiting',             'Recruiting & Talent Acquisition',    'practice_area', 'people_talent', true),
  ('pt_hr_business',            'HR Business Partner',                'practice_area', 'people_talent', true),
  ('pt_compensation',           'Compensation & Benefits',            'practice_area', 'people_talent', true),
  ('pt_learning_development',   'Learning & Development',             'practice_area', 'people_talent', true);

-- ────────────────────────────────────────────
-- 5. Layer 3: TOPICS
-- Legal: FULL coverage (~35 topics across 8 practice areas)
-- Other depts: scaffold (~25 topics, 2-3 per practice area)
-- ────────────────────────────────────────────
INSERT INTO sme_topics (id, display, domain, aliases, parent_id, exposable) VALUES

  -- ── Legal / Trade Compliance (Ostroff) ──
  ('article_14_restricted_transfer','Article 14 Restricted Transfer Review','legal_trade_compliance',
    ARRAY['article 14','restricted commodity transfer','restricted transfer','mcc article 14','trade compliance review'], NULL, true),
  ('category_b_classification',     'Category B Item Classification',        'legal_trade_compliance',
    ARRAY['category b','encryption hardware','dual-use components','classification screen','cat b'], NULL, true),
  ('compliance_certification',      'Compliance Certification & Audit',      'legal_trade_compliance',
    ARRAY['compliance certification','compliance audit','certification renewal'], NULL, true),
  ('export_licensing',              'Export Licensing for Restricted Tech',  'legal_trade_compliance',
    ARRAY['export licensing','export license','restricted tech export'], NULL, true),
  ('sanctions_screening',           'Sanctions Screening',                   'legal_trade_compliance',
    ARRAY['sanctions','sanctions screening','partner screening'], NULL, true),
  ('cross_zone_shipment_docs',      'Cross-Zone Shipment Documentation',     'legal_trade_compliance',
    ARRAY['cross-zone shipment','shipment documentation','tier-2 zone routing'], NULL, true),

  -- ── Legal / IP (Hanada) ──
  ('article_33_algorithm_registration','MCC Article 33 Algorithm Registration','legal_ip',
    ARRAY['article 33','algorithm registration','algorithm protection','mez algorithm registry'], NULL, true),
  ('article_34_trade_secret',       'Article 34 Trade Secret Enforcement',  'legal_ip',
    ARRAY['article 34','trade secret','trade secret enforcement','secrecy measures'], NULL, true),
  ('article_35_cross_zone_ip',      'Article 35 Cross-Zone IP Transfer',    'legal_ip',
    ARRAY['article 35','cross-zone ip','ip licensing review','data licensing'], NULL, true),
  ('algorithm_patent_strategy',     'Algorithm Patent Prosecution Strategy','legal_ip',
    ARRAY['patent strategy','algorithm patent','ml model licensing','patent prosecution'], NULL, true),
  ('ip_licensing_review',           'IP Licensing & DPA Review',            'legal_ip',
    ARRAY['licensing review','dpa','data processing agreement','license terms'], NULL, true),
  ('trademark_protection',          'Trademark Protection',                  'legal_ip',
    ARRAY['trademark','brand protection','tm registration'], NULL, true),

  -- ── Legal / Litigation (Patel) ──
  ('mez_tribunal_filing',           'MEZ Tribunal Filing & Oral Advocacy',  'legal_litigation',
    ARRAY['mez tribunal','tribunal filing','tribunal advocacy','oral advocacy'], NULL, true),
  ('article_44_arbitration',        'Article 44 Arbitration Procedure',     'legal_litigation',
    ARRAY['article 44','arbitration','arbitration filing','arbitration panel'], NULL, true),
  ('article_43_mediation',          'Article 43 Pre-Arbitration Mediation', 'legal_litigation',
    ARRAY['article 43','mediation','pre-arbitration','mandatory mediation'], NULL, true),
  ('article_48_appeal',             'Article 48 Appeal Pathway',            'legal_litigation',
    ARRAY['article 48','appeal','appeal pathway','post-decision appeal'], NULL, true),
  ('article_42_compliance_action',  'Article 42 Compliance Action Response','legal_litigation',
    ARRAY['article 42','notice of compliance action','noca response','21-day response'], NULL, true),
  ('settlement_negotiation',        'Settlement Negotiation',                'legal_litigation',
    ARRAY['settlement','settlement negotiation','pre-trial settlement'], NULL, true),
  ('cross_border_enforcement',      'Cross-Border Enforcement Actions',      'legal_litigation',
    ARRAY['cross-border enforcement','enforcement action','article 47'], NULL, true),

  -- ── Legal / Privacy (Wei) ──
  ('article_36_consent',            'Article 36 Consent Framework',          'legal_privacy',
    ARRAY['article 36','consent','consent framework','bundled consent','specific consent'], NULL, true),
  ('article_37_38_cross_zone_data', 'Articles 37-38 Cross-Zone Data Transfer','legal_privacy',
    ARRAY['article 37','article 38','cross-zone data','personal data transfer','standard clauses','adequacy decision'], NULL, true),
  ('article_39_breach_notification','Article 39 Breach Notification 72-Hour','legal_privacy',
    ARRAY['article 39','breach notification','data breach','72-hour rule','breach response'], NULL, true),
  ('article_40_subject_access',     'Article 40 Data Subject Access Rights','legal_privacy',
    ARRAY['article 40','data subject access','dsar','subject rights'], NULL, true),
  ('article_41_pia',                'Article 41 Privacy Impact Assessment', 'legal_privacy',
    ARRAY['article 41','privacy impact assessment','pia','algorithmic accountability'], NULL, true),
  ('vendor_dpa_review',             'Vendor DPA Review',                     'legal_privacy',
    ARRAY['vendor dpa','dpa review','vendor agreement','data processing agreement'], NULL, true),

  -- ── Legal / Commercial Contracts ──
  ('contract_negotiation',          'Contract Negotiation & Drafting',       'legal_commercial',
    ARRAY['contract negotiation','contract drafting','msa negotiation'], NULL, true),
  ('vendor_agreements',             'Vendor Agreement Review',               'legal_commercial',
    ARRAY['vendor agreement','vendor contract','supplier contract'], NULL, true),
  ('sla_review',                    'SLA Review & Drafting',                 'legal_commercial',
    ARRAY['sla','service level agreement','sla review'], NULL, true),
  ('termination_clauses',           'Termination & Renewal Clauses',         'legal_commercial',
    ARRAY['termination clause','renewal clause','exit clause'], NULL, true),

  -- ── Legal / Employment ──
  ('employment_disputes',           'Employment Disputes & Grievances',      'legal_employment',
    ARRAY['employment dispute','workplace dispute','grievance','wrongful termination'], NULL, true),
  ('workplace_compliance',          'Workplace Policy & Compliance',         'legal_employment',
    ARRAY['workplace policy','employment compliance'], NULL, true),
  ('employee_classification',       'Employee Classification',               'legal_employment',
    ARRAY['employee classification','contractor classification','1099 vs w2'], NULL, true),

  -- ── Legal / Regulatory ──
  ('regulatory_filings',            'Regulatory Filings & Submissions',      'legal_regulatory',
    ARRAY['regulatory filing','government filing','regulatory submission'], NULL, true),
  ('government_relations',          'Government Relations & Lobbying',       'legal_regulatory',
    ARRAY['government relations','lobbying','public policy engagement'], NULL, true),
  ('policy_advocacy',               'Policy Advocacy',                       'legal_regulatory',
    ARRAY['policy advocacy','industry advocacy','position papers'], NULL, true),

  -- ── Legal / Corporate ──
  ('ma_due_diligence',              'M&A Due Diligence',                     'legal_corporate',
    ARRAY['m&a','due diligence','merger','acquisition'], NULL, true),
  ('corporate_governance',          'Corporate Governance',                  'legal_corporate',
    ARRAY['corporate governance','board governance','fiduciary duty'], NULL, true),
  ('securities_compliance',         'Securities Compliance',                 'legal_corporate',
    ARRAY['securities','sec filings','public company compliance'], NULL, true),

  -- ── Network & Tech (scaffold) ──
  ('5g_rollout',                    '5G Network Rollout',                    'nt_wireless',
    ARRAY['5g','5g rollout','5g deployment'], NULL, true),
  ('spectrum_management',           'Spectrum Management',                   'nt_wireless',
    ARRAY['spectrum','frequency management','spectrum allocation'], NULL, true),
  ('network_outage_response',       'Network Outage Response',               'nt_operations',
    ARRAY['network outage','outage response','noc'], NULL, true),
  ('incident_response',             'Security Incident Response',            'nt_cybersecurity',
    ARRAY['incident response','security incident','breach response'], NULL, true),
  ('threat_intelligence',           'Threat Intelligence',                   'nt_cybersecurity',
    ARRAY['threat intel','cyber threat','threat hunting'], NULL, true),
  ('data_warehouse',                'Data Warehouse Management',             'nt_data_analytics',
    ARRAY['data warehouse','snowflake','data lake'], NULL, true),
  ('cloud_migration',               'Cloud Migration & Architecture',        'nt_software_cloud',
    ARRAY['cloud migration','aws migration','cloud architecture'], NULL, true),

  -- ── Consumer Markets (scaffold) ──
  ('brand_strategy',                'Brand Strategy & Identity',             'cm_brand',
    ARRAY['brand strategy','brand identity','brand positioning'], NULL, true),
  ('paid_search',                   'Paid Search & SEM',                     'cm_digital_marketing',
    ARRAY['paid search','sem','google ads'], NULL, true),
  ('store_operations',              'Store Operations & Field Sales',        'cm_retail_operations',
    ARRAY['store operations','retail field','store layout'], NULL, true),
  ('media_relations',               'Media Relations & PR',                  'cm_pr_communications',
    ARRAY['media relations','press release','public relations'], NULL, true),

  -- ── Business Markets (scaffold) ──
  ('enterprise_account_management', 'Enterprise Account Management',         'bm_enterprise_sales',
    ARRAY['enterprise account','account management','strategic accounts'], NULL, true),
  ('partner_enablement',            'Partner Enablement & Co-Selling',       'bm_partnerships',
    ARRAY['partner enablement','channel partnerships','co-sell'], NULL, true),
  ('rfp_response',                  'RFP & Proposal Response',               'bm_solutions_engineering',
    ARRAY['rfp','proposal','rfp response'], NULL, true),

  -- ── Customer Experience (scaffold) ──
  ('billing_disputes',              'Consumer Billing Disputes',             'ce_consumer_care',
    ARRAY['billing dispute','billing issue','overcharge'], NULL, true),
  ('business_escalations',          'B2B Escalation Management',             'ce_business_care',
    ARRAY['b2b escalation','enterprise escalation','sla breach response'], NULL, true),
  ('device_troubleshooting',        'Device Troubleshooting',                'ce_technical_support',
    ARRAY['device troubleshooting','tech support','device support'], NULL, true),

  -- ── Finance & Ops (scaffold) ──
  ('revenue_recognition',           'Revenue Recognition (ASC 606)',         'fo_accounting',
    ARRAY['revenue recognition','asc 606','revrec'], NULL, true),
  ('quarterly_forecast',            'Quarterly Forecast & Variance Analysis','fo_fpa',
    ARRAY['forecast','variance analysis','quarterly forecast'], NULL, true),
  ('cash_management',               'Cash Management & Liquidity',           'fo_treasury',
    ARRAY['cash management','liquidity','treasury operations'], NULL, true),
  ('sox_controls',                  'SOX Internal Controls',                 'fo_sox_compliance',
    ARRAY['sox','internal controls','financial controls','sarbox'], NULL, true),

  -- ── People & Talent (scaffold) ──
  ('engineering_recruiting',        'Engineering & Tech Recruiting',         'pt_recruiting',
    ARRAY['engineering recruiting','tech recruiting','swe recruiting'], NULL, true),
  ('employee_relations',            'Employee Relations',                    'pt_hr_business',
    ARRAY['employee relations','performance management','hr issues'], NULL, true),
  ('total_rewards',                 'Total Rewards & Equity',                'pt_compensation',
    ARRAY['total rewards','compensation strategy','equity'], NULL, true),
  ('leadership_development',        'Leadership Development & Coaching',     'pt_learning_development',
    ARRAY['leadership development','executive coaching','manager training'], NULL, true);

-- ────────────────────────────────────────────
-- 6. Domain aliases (helps LLM normalize free-text input)
-- ────────────────────────────────────────────
INSERT INTO sme_domain_aliases (alias, domain_value) VALUES
  -- Legal department + practice areas
  ('legal','legal'), ('law','legal'), ('legal department','legal'),
  ('office of general counsel','legal'), ('ogc','legal'), ('legal & regulatory','legal'),
  ('trade compliance','legal_trade_compliance'), ('export control','legal_trade_compliance'),
  ('mez trade compliance','legal_trade_compliance'), ('compliance','legal_trade_compliance'),
  ('export compliance','legal_trade_compliance'), ('mcc compliance','legal_trade_compliance'),
  ('intellectual property','legal_ip'), ('ip','legal_ip'), ('ip law','legal_ip'),
  ('patent','legal_ip'), ('trademark','legal_ip'),
  ('digital asset protections','legal_ip'), ('mez digital asset','legal_ip'),
  ('litigation','legal_litigation'), ('dispute resolution','legal_litigation'),
  ('arbitration','legal_litigation'), ('mez dispute resolution','legal_litigation'),
  ('tribunal','legal_litigation'),
  ('privacy','legal_privacy'), ('data protection','legal_privacy'), ('gdpr','legal_privacy'),
  ('mez privacy','legal_privacy'), ('privacy & data protection','legal_privacy'),
  ('commercial contracts','legal_commercial'), ('contracts','legal_commercial'),
  ('employment law','legal_employment'), ('labor','legal_employment'), ('hr legal','legal_employment'),
  ('regulatory','legal_regulatory'), ('government affairs','legal_regulatory'),
  ('corporate','legal_corporate'), ('m&a','legal_corporate'), ('securities','legal_corporate'),
  -- Network & Tech
  ('network','network_technology'), ('network & technology','network_technology'),
  ('engineering','network_technology'), ('technology','network_technology'),
  ('5g','nt_wireless'), ('wireless','nt_wireless'),
  ('network operations','nt_operations'), ('noc','nt_operations'),
  ('cybersecurity','nt_cybersecurity'), ('security','nt_cybersecurity'), ('infosec','nt_cybersecurity'),
  ('data analytics','nt_data_analytics'), ('data science','nt_data_analytics'),
  ('cloud','nt_software_cloud'), ('software','nt_software_cloud'),
  -- Consumer Markets
  ('marketing','consumer_markets'), ('marketing & brand','consumer_markets'),
  ('consumer marketing','consumer_markets'),
  ('brand','cm_brand'),
  ('digital marketing','cm_digital_marketing'), ('digital','cm_digital_marketing'),
  ('consumer sales','cm_consumer_sales'),
  ('retail','cm_retail_operations'),
  ('pr','cm_pr_communications'), ('communications','cm_pr_communications'),
  -- Business Markets
  ('b2b sales','business_markets'),
  ('enterprise sales','bm_enterprise_sales'),
  ('partnerships','bm_partnerships'),
  ('solutions engineering','bm_solutions_engineering'),
  -- Customer Experience
  ('customer experience','customer_experience'), ('care','customer_experience'),
  ('consumer care','ce_consumer_care'),
  ('business care','ce_business_care'),
  ('tech support','ce_technical_support'), ('technical support','ce_technical_support'),
  -- Finance & Ops
  ('finance','finance_operations'), ('finance & operations','finance_operations'),
  ('accounting','fo_accounting'),
  ('fp&a','fo_fpa'), ('financial planning','fo_fpa'),
  ('treasury','fo_treasury'),
  ('sox','fo_sox_compliance'), ('financial compliance','fo_sox_compliance'),
  -- People
  ('hr','people_talent'), ('people','people_talent'), ('talent','people_talent'),
  ('human resources','people_talent'),
  ('recruiting','pt_recruiting'), ('talent acquisition','pt_recruiting'),
  ('hr business partner','pt_hr_business'), ('hrbp','pt_hr_business'),
  ('compensation','pt_compensation'), ('total rewards','pt_compensation'),
  ('learning','pt_learning_development'), ('learning & development','pt_learning_development'),
  ('l&d','pt_learning_development')
ON CONFLICT (alias) DO UPDATE SET domain_value = EXCLUDED.domain_value;

COMMIT;
