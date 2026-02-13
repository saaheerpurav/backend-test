const express = require('express');
const { supabase } = require('../config/supabase');

const router = express.Router();

const toPositiveInt = (value, fallback) => {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
};

const createShortName = (name) => {
  if (!name || name.length <= 40) {
    return name;
  }
  const words = String(name).split(/\s+/);
  if (words.length <= 3) {
    return name;
  }
  const significantWords = words.filter((word) => (
    word.length > 2
    && !['of', 'on', 'in', 'at', 'the', 'and', 'or', 'for', 'with'].includes(word.toLowerCase())
  ));
  if (significantWords.length >= 2 && significantWords.length <= 5) {
    const acronym = significantWords.map((word) => word.charAt(0).toUpperCase()).join('');
    const year = String(name).match(/20\d{2}/)?.[0];
    return year ? `${acronym} ${year}` : acronym;
  }
  return `${String(name).substring(0, 37)}...`;
};

const isVirtualConference = (name, url) => {
  const combined = `${name || ''} ${url || ''}`.toLowerCase();
  return combined.includes('virtual') || combined.includes('online') || combined.includes('webinar');
};

const isHybridConference = (name, url) => {
  const combined = `${name || ''} ${url || ''}`.toLowerCase();
  return combined.includes('hybrid');
};

const transformConference = (conference) => ({
  id: conference.id,
  name: conference.conference_name,
  shortName: createShortName(conference.conference_name),
  startDate: conference.start_date,
  endDate: conference.end_date,
  website: conference.event_url || conference.source_url,
  sourceUrl: conference.source_url,
  isVirtual: isVirtualConference(conference.conference_name, conference.event_url),
  isHybrid: isHybridConference(conference.conference_name, conference.event_url),
  // Keep raw fields for clients already coupled to DB naming.
  conference_name: conference.conference_name,
  start_date: conference.start_date,
  end_date: conference.end_date,
  event_url: conference.event_url,
});

/**
 * @swagger
 * /api/conferences:
 *   get:
 *     summary: Get conferences with pagination and filters
 *     tags: [Resources]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: offset
 *         schema: { type: integer, minimum: 0, default: 0 }
 *       - in: query
 *         name: searchQuery
 *         schema: { type: string }
 *       - in: query
 *         name: dateFilter
 *         schema: { type: string, enum: [upcoming, past, current, all] }
 *       - in: query
 *         name: startDateFrom
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: startDateTo
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: hasEndDate
 *         schema: { type: boolean }
 *     responses:
 *       200:
 *         description: Conferences fetched successfully
 *       500:
 *         description: Failed to fetch conferences
 */
router.get('/', async (req, res) => {
  try {
    const limit = Math.min(toPositiveInt(req.query.limit, 20), 100);
    const offset = toPositiveInt(req.query.offset, 0);

    const searchQuery = String(req.query.searchQuery || '').trim();
    const dateFilter = String(req.query.dateFilter || 'all').trim();
    const startDateFrom = String(req.query.startDateFrom || '').trim();
    const startDateTo = String(req.query.startDateTo || '').trim();
    const hasEndDateRaw = req.query.hasEndDate;

    let query = supabase
      .from('conferences')
      .select('*', { count: 'exact' })
      .order('start_date', { ascending: false })
      .order('id', { ascending: true });

    if (searchQuery) {
      query = query.ilike('conference_name', `%${searchQuery}%`);
    }

    const today = new Date().toISOString().split('T')[0];
    if (dateFilter === 'upcoming') {
      query = query.gte('start_date', today);
    } else if (dateFilter === 'past') {
      query = query.lt('start_date', today);
    } else if (dateFilter === 'current') {
      query = query
        .lte('start_date', today)
        .or(`end_date.gte.${today},end_date.is.null`);
    }

    if (startDateFrom) {
      query = query.gte('start_date', startDateFrom);
    }
    if (startDateTo) {
      query = query.lte('start_date', startDateTo);
    }

    if (typeof hasEndDateRaw === 'string') {
      if (hasEndDateRaw === 'true') {
        query = query.not('end_date', 'is', null);
      } else if (hasEndDateRaw === 'false') {
        query = query.is('end_date', null);
      }
    }

    const { data, error, count } = await query.range(offset, offset + limit - 1);
    if (error) {
      console.error('Conferences API error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch conferences',
      });
    }

    const transformed = (data || []).map(transformConference);
    const totalCount = count || 0;
    const hasMore = offset + limit < totalCount;
    const nextOffset = hasMore ? offset + limit : null;

    return res.json({
      success: true,
      status: 'success',
      data: transformed,
      conferences: transformed,
      count: totalCount,
      totalCount,
      hasMore,
      nextOffset,
    });
  } catch (error) {
    console.error('Conferences API unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/conferences/stats:
 *   get:
 *     summary: Get conference date-range summary stats
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: Conference stats fetched successfully
 *       500:
 *         description: Failed to fetch conference stats
 */
router.get('/stats', async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('conferences')
      .select('start_date, end_date');

    if (error) {
      console.error('Conferences stats API error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch conference stats',
      });
    }

    const today = new Date().toISOString().split('T')[0];
    const rows = data || [];

    let upcoming = 0;
    let past = 0;
    let current = 0;
    let withEndDate = 0;
    let withoutEndDate = 0;

    rows.forEach((row) => {
      if (row.end_date) {
        withEndDate += 1;
      } else {
        withoutEndDate += 1;
      }

      const start = row.start_date;
      const end = row.end_date;
      if (start > today) {
        upcoming += 1;
      } else if (end && end >= today) {
        current += 1;
      } else if (!end && start <= today) {
        current += 1;
      } else {
        past += 1;
      }
    });

    return res.json({
      success: true,
      status: 'success',
      data: {
        total: rows.length,
        upcoming,
        past,
        current,
        withEndDate,
        withoutEndDate,
      },
    });
  } catch (error) {
    console.error('Conferences stats API unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
});

module.exports = router;
