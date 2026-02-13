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
 * /api/journals:
 *   get:
 *     summary: Get ABDC journals with pagination and filters
 *     tags: [Resources]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: pageSize
 *         schema: { type: integer, minimum: 1, maximum: 200, default: 50 }
 *       - in: query
 *         name: searchQuery
 *         schema: { type: string }
 *       - in: query
 *         name: ranking
 *         schema: { type: string, enum: [A*, A, B, C, All] }
 *       - in: query
 *         name: publisher
 *         schema: { type: string }
 *       - in: query
 *         name: forCode
 *         schema: { type: number }
 *     responses:
 *       200:
 *         description: Journals fetched successfully
 *       500:
 *         description: Failed to fetch journals
 */
router.get('/', async (req, res) => {
  try {
    const page = toPositiveInt(req.query.page, 1);
    const pageSize = Math.min(toPositiveInt(req.query.pageSize, 50), 200);

    const searchQuery = String(req.query.searchQuery || '').trim();
    const ranking = String(req.query.ranking || '').trim();
    const publisher = String(req.query.publisher || '').trim();
    const forCode = req.query.forCode;

    let query = supabase
      .from('journals')
      .select('*', { count: 'exact' });

    if (searchQuery) {
      query = query.or(`"Journal Title".ilike.%${searchQuery}%,"Publisher".ilike.%${searchQuery}%`);
    }

    if (ranking && ranking !== 'All') {
      if (ranking === 'A*') {
        query = query.in('"2022 rating"', ['A*', 'A* ']);
      } else {
        query = query.in('"2022 rating"', [ranking, `${ranking} `]);
      }
    }

    if (publisher) {
      query = query.ilike('"Publisher"', `%${publisher}%`);
    }

    const parsedForCode = Number(forCode);
    if (!Number.isNaN(parsedForCode) && Number.isFinite(parsedForCode)) {
      query = query.eq('"FoR"', parsedForCode);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    const { data, error, count } = await query
      .range(from, to)
      .order('"Journal Title"', { ascending: true });

    if (error) {
      console.error('Journals API error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch journals',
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
    console.error('Journals API unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/journals/ranking-counts:
 *   get:
 *     summary: Get ABDC journal ranking counts (A*, A, B, C)
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: Ranking counts fetched successfully
 *       500:
 *         description: Failed to fetch ranking counts
 */
router.get('/ranking-counts', async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('journals')
      .select('"2022 rating"');

    if (error) {
      console.error('Journals ranking counts API error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch journal ranking counts',
      });
    }

    const counts = {
      'A*': 0,
      A: 0,
      B: 0,
      C: 0,
    };

    (data || []).forEach((row) => {
      const rating = String(row['2022 rating'] || '').trim();
      if (rating === 'A*' || rating === 'A' || rating === 'B' || rating === 'C') {
        counts[rating] += 1;
      }
    });

    return res.json({
      success: true,
      status: 'success',
      data: counts,
      ...counts,
    });
  } catch (error) {
    console.error('Journals ranking counts unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/journals/publishers:
 *   get:
 *     summary: Get unique journal publishers for filters
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: Publishers fetched successfully
 *       500:
 *         description: Failed to fetch publishers
 */
router.get('/publishers', async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('journals')
      .select('"Publisher"')
      .not('"Publisher"', 'is', null)
      .order('"Publisher"', { ascending: true });

    if (error) {
      console.error('Journals publishers API error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch publishers',
      });
    }

    const publishers = [...new Set((data || [])
      .map((row) => String(row.Publisher || '').trim())
      .filter(Boolean))];

    return res.json({
      success: true,
      status: 'success',
      data: publishers,
      count: publishers.length,
    });
  } catch (error) {
    console.error('Journals publishers unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

module.exports = router;
