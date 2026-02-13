const express = require('express');
const router = express.Router();
const { supabase } = require('../config/supabase');

/**
 * @swagger
 * /api/research/domains:
 *   get:
 *     summary: Get research domains hierarchy
 *     tags: [Research]
 *     responses:
 *       200:
 *         description: Research domains hierarchy retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: integer
 *                       name:
 *                         type: string
 *                       specialties:
 *                         type: array
 *                         items:
 *                           type: object
 *                           properties:
 *                             id:
 *                               type: integer
 *                             name:
 *                               type: string
 *                             areas:
 *                               type: array
 *                               items:
 *                                 type: object
 *                                 properties:
 *                                   id:
 *                                     type: integer
 *                                   name:
 *                                     type: string
 *       500:
 *         description: Internal server error
 */
router.get('/domains', async (req, res, next) => {
  try {
    const { data: domains, error: dErr } = await supabase
      .from('research_domains')
      .select('id,name')
      .order('name', { ascending: true });
    if (dErr) {throw dErr;}

    const { data: specialties, error: sErr } = await supabase
      .from('research_specialties')
      .select('id,name,domain_id')
      .order('name', { ascending: true });
    if (sErr) {throw sErr;}

    const { data: areas, error: aErr } = await supabase
      .from('research_areas')
      .select('id,name,specialty_id')
      .order('name', { ascending: true });
    if (aErr) {throw aErr;}

    // Assemble hierarchy
    const specialtyMap = {};
    specialties.forEach(s => {
      specialtyMap[s.id] = { id: s.id, name: s.name, domain_id: s.domain_id, areas: [] };
    });
    areas.forEach(a => {
      if (specialtyMap[a.specialty_id]) {specialtyMap[a.specialty_id].areas.push({ id: a.id, name: a.name });}
    });

    const domainMap = {};
    domains.forEach(d => {
      domainMap[d.id] = { id: d.id, name: d.name, specialties: [] };
    });
    Object.values(specialtyMap).forEach(s => {
      if (domainMap[s.domain_id]) {domainMap[s.domain_id].specialties.push(s);}
    });

    const result = Object.values(domainMap);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
