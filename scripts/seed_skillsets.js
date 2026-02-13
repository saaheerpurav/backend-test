// Load environment variables when running this script directly
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { supabase } = require('../config/supabase');

async function seed() {
  const filePath = path.join(__dirname, '..', 'config', 'skillsets.json');
  if (!fs.existsSync(filePath)) {
    console.error('skillsets.json not found at', filePath);
    process.exit(1);
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  const data = JSON.parse(raw);

  const domains = data.domain_skillsets || {};
  const skillsToUpsert = [];

  // Flatten the JSON structure into records: { name, domain, specialty }
  for (const domainName of Object.keys(domains)) {
    const domainObj = domains[domainName];
    const specialties = domainObj.specialties || {};

    for (const specialtyName of Object.keys(specialties)) {
      const specialty = specialties[specialtyName];

      // prefer all_required_skills if present, otherwise combine arrays
      const allSkills = specialty.all_required_skills || [];

      if (allSkills.length === 0) {
        const combined = [];
        ['core_skills', 'specialized_skills', 'tools'].forEach((k) => {
          if (Array.isArray(specialty[k])) {combined.push(...specialty[k]);}
        });
        combined.forEach((s) => allSkills.push(s));
      }

      for (const skillName of allSkills) {
        skillsToUpsert.push({
          name: skillName,
          domain: domainName,
          specialty: specialtyName,
        });
      }
    }
  }

  if (skillsToUpsert.length === 0) {
    console.log('No skills found to seed.');
    return;
  }

  // Deduplicate by name+domain+specialty
  const uniqueMap = new Map();
  for (const s of skillsToUpsert) {
    const key = `${s.name}:::${s.domain}:::${s.specialty}`;
    if (!uniqueMap.has(key)) {uniqueMap.set(key, s);}
  }

  const uniqueSkills = Array.from(uniqueMap.values()).map((s) => ({
    name: s.name,
    domain: s.domain,
    specialty: s.specialty,
  }));

  // Upsert into Supabase `skills` table. Requires a unique constraint on (name, domain, specialty).
  try {
    // Supabase upsert accepts an array
    const { data, error } = await supabase.from('skills').upsert(uniqueSkills, { onConflict: 'name,domain,specialty' }).select();
    if (error) {
      console.error('Supabase upsert error:', error);
      process.exit(1);
    }

    console.log(`Seeded ${data.length} skills into the skills table.`);
  } catch (err) {
    console.error('Unexpected error seeding skills:', err);
    process.exit(1);
  }
}

seed();
