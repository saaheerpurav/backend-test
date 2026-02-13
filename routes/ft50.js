const express = require('express');
const { supabase } = require('../config/supabase');

const router = express.Router();

const toPositiveInt = (value, fallback) => {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

/**
 * @swagger
 * /api/ft50:
 *   get:
 *     summary: Get FT50 journals with pagination and search
 *     tags: [Resources]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: pageSize
 *         schema: { type: integer, minimum: 1, maximum: 200, default: 25 }
 *       - in: query
 *         name: searchQuery
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: FT50 journals fetched successfully
 *       500:
 *         description: Failed to fetch FT50 journals
 */
router.get('/', async (req, res) => {
  try {
    const page = toPositiveInt(req.query.page, 1);
    const pageSize = Math.min(toPositiveInt(req.query.pageSize, 25), 200);
    const searchQuery = String(req.query.searchQuery || '').trim();

    let query = supabase
      .from('FT50')
      .select('*', { count: 'exact' });

    if (searchQuery) {
      query = query.ilike('Journal', `%${searchQuery}%`);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data, error, count } = await query
      .range(from, to)
      .order('No', { ascending: true });

    if (error) {
      console.error('FT50 API error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch FT50 journals',
      });
    }

    const journals = data || [];
    const totalCount = count || 0;
    const hasMore = from + pageSize < totalCount;
    const nextPage = hasMore ? page + 1 : null;

    return res.json({
      success: true,
      status: 'success',
      data: journals,
      journals,
      totalCount,
      hasMore,
      nextPage,
    });
  } catch (error) {
    console.error('FT50 API unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

module.exports = router;
