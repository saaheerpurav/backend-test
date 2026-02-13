-- Migration: add research domain/specialty/area references to profile tables
-- Purpose: allow storing canonical ids instead of free-text 'specialization' / 'areas_of_expertise'
-- Run this after the research_* tables exist (apply 001 first)

-- Guide profiles: add primary references and a jsonb array for multiple area ids
ALTER TABLE IF EXISTS guide_profiles
  ADD COLUMN IF NOT EXISTS primary_domain_id uuid REFERENCES research_domains(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_specialty_id uuid REFERENCES research_specialties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_research_area_id uuid REFERENCES research_areas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS areas_of_expertise_ids jsonb;

CREATE INDEX IF NOT EXISTS idx_guide_profiles_primary_domain_id ON guide_profiles(primary_domain_id);
CREATE INDEX IF NOT EXISTS idx_guide_profiles_primary_specialty_id ON guide_profiles(primary_specialty_id);

-- Scholar profiles: similar set of columns
ALTER TABLE IF EXISTS scholar_profiles
  ADD COLUMN IF NOT EXISTS primary_domain_id uuid REFERENCES research_domains(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_specialty_id uuid REFERENCES research_specialties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_research_area_id uuid REFERENCES research_areas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS areas_of_interest_ids jsonb;

CREATE INDEX IF NOT EXISTS idx_scholar_profiles_primary_domain_id ON scholar_profiles(primary_domain_id);
CREATE INDEX IF NOT EXISTS idx_scholar_profiles_primary_specialty_id ON scholar_profiles(primary_specialty_id);

-- Notes:
-- 1) We intentionally keep the existing free-text `specialization` and `areas_of_expertise` columns
--    to allow a smooth migration. After import/mapping is complete and frontend uses the new ids,
--    you can drop or deprecate the free-text columns.
-- 2) To migrate existing free-text values to ids, run a mapping script that looks up the best
--    matching research_domains/research_specialties/research_areas by name or name_ci and updates
--    the new *_id columns. This process is application-specific and may require manual review.
