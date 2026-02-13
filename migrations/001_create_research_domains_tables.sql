-- Migration: create tables for research domains, specialties and skills
-- Run this using your preferred migration tool or psql against the Supabase database

-- domains: high-level domains (e.g., Computer Science)
CREATE TABLE IF NOT EXISTS research_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  created_at timestamptz DEFAULT now()
);

-- specialties: linked to a domain
CREATE TABLE IF NOT EXISTS research_specialties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain_id uuid REFERENCES research_domains(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  created_at timestamptz DEFAULT now()
);

-- research_areas or skills: linked to a specialty (or domain)
CREATE TABLE IF NOT EXISTS research_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  specialty_id uuid REFERENCES research_specialties(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- Indexes for fast lookup
CREATE INDEX IF NOT EXISTS idx_research_domains_name ON research_domains(lower(name));
CREATE INDEX IF NOT EXISTS idx_research_specialties_name ON research_specialties(lower(name));
CREATE INDEX IF NOT EXISTS idx_research_areas_name ON research_areas(lower(name));

-- Case-insensitive generated columns + unique indexes (helpful for idempotent upserts)
-- These create stored lowercase variants and enforce uniqueness on a case-insensitive basis.
ALTER TABLE IF EXISTS research_domains
  ADD COLUMN IF NOT EXISTS name_ci text GENERATED ALWAYS AS (lower(name)) STORED;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_research_domains_name_ci ON research_domains(name_ci);

ALTER TABLE IF EXISTS research_specialties
  ADD COLUMN IF NOT EXISTS name_ci text GENERATED ALWAYS AS (lower(name)) STORED;
-- uniqueness per-domain (domain_id + lower(name))
CREATE UNIQUE INDEX IF NOT EXISTS uniq_research_specialties_domain_name_ci ON research_specialties(domain_id, name_ci);

ALTER TABLE IF EXISTS research_areas
  ADD COLUMN IF NOT EXISTS name_ci text GENERATED ALWAYS AS (lower(name)) STORED;
-- uniqueness per-specialty (specialty_id + lower(name))
CREATE UNIQUE INDEX IF NOT EXISTS uniq_research_areas_specialty_name_ci ON research_areas(specialty_id, name_ci);
