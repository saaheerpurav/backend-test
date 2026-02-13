const express = require('express');
const { supabase } = require('../config/supabase');
const { institutionSchemas } = require('../validation/schemas');
const router = express.Router();

/**
 * @swagger
 * /api/institutions:
 *   get:
 *     summary: Get all institutions with pagination and filtering
 *     tags: [Institutions]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 100
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search by name or state
 *       - in: query
 *         name: state
 *         schema:
 *           type: string
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of institutions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     institutions:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Institution'
 *                     pagination:
 *                       type: object
 *                       properties:
 *                         page:
 *                           type: integer
 *                         limit:
 *                           type: integer
 *                         total:
 *                           type: integer
 *                         totalPages:
 *                           type: integer
 *       500:
 *         description: Internal server error
 */
router.get('/', async (req, res, next) => {
  try {
    const {
      page = 1,
      limit = 100,
      type,
      state,
      city,
      search,
      sort = 'name',
    } = req.query;

    const offset = (page - 1) * limit;

    let query = supabase
      .from('institutions_new')
      .select('id, created_at, name, rank, state, website, phd_application_link, logo_url')
      .range(offset, offset + limit - 1);

    // Apply filters
    if (type) {
      query = query.eq('type', type);
    }

    if (state) {
      query = query.eq('state', state);
    }

    if (city) {
      query = query.eq('city', city);
    }

    if (search) {
      query = query.or(`name.ilike.%${search}%,state.ilike.%${search}%`);
    }

    // Apply sorting
    const validSortFields = ['name', 'state', 'rank', 'created_at'];
    const sortField = validSortFields.includes(sort) ? sort : 'name';

    // Apply sorting
    query = query.order(sortField, { ascending: true });

    const { data: institutions, error } = await query;

    // Transform the data to match the expected format
    const transformedInstitutions = institutions?.map(inst => ({
      id: inst.id,
      name: inst.name,
      rank: inst.rank,
      state: inst.state,
      website: inst.website,
      phd_application_link: inst.phd_application_link,
      logo_url: inst.logo_url,
      created_at: inst.created_at,
    }));

    if (error) {
      throw error;
    }

    // Get total count for pagination
    let countQuery = supabase
      .from('institutions_new')
      .select('id', { count: 'exact', head: true });

    if (type) { countQuery = countQuery.eq('type', type); }
    if (state) { countQuery = countQuery.eq('state', state); }
    if (city) { countQuery = countQuery.eq('city', city); }
    if (search) {
      countQuery = countQuery.or(`name.ilike.%${search}%,state.ilike.%${search}%`);
    }

    const { count } = await countQuery;

    res.json({
      success: true,
      data: {
        institutions: transformedInstitutions,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count || 0,
          totalPages: Math.ceil((count || 0) / limit),
        },
      },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/stats:
 *   get:
 *     summary: Get institution statistics
 *     tags: [Institutions]
 *     responses:
 *       200:
 *         description: Statistics retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     totalInstitutions:
 *                       type: integer
 *                     byType:
 *                       type: object
 *                     topStates:
 *                       type: object
 *       500:
 *         description: Internal server error
 */
router.get('/stats', async (req, res, next) => {
  try {
    // Total institutions
    const { count: totalInstitutions } = await supabase
      .from('institutions_new')
      .select('*', { count: 'exact', head: true });

    // Institutions by type
    const { data: typeStats } = await supabase
      .from('institutions_new')
      .select('type')
      .not('type', 'is', null);

    // Institutions by state
    const { data: stateStats } = await supabase
      .from('institutions_new')
      .select('state')
      .not('state', 'is', null);

    // Count by type
    const typeCount = typeStats.reduce((acc, item) => {
      acc[item.type] = (acc[item.type] || 0) + 1;
      return acc;
    }, {});

    // Count by state (top 10)
    const stateCount = stateStats.reduce((acc, item) => {
      acc[item.state] = (acc[item.state] || 0) + 1;
      return acc;
    }, {});

    const topStates = Object.entries(stateCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .reduce((acc, [state, count]) => {
        acc[state] = count;
        return acc;
      }, {});

    res.json({
      success: true,
      data: {
        totalInstitutions: totalInstitutions || 0,
        byType: typeCount,
        topStates,
      },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/{id}:
 *   get:
 *     summary: Get specific institution by ID
 *     tags: [Institutions]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Institution ID
 *     responses:
 *       200:
 *         description: Institution details retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     institution:
 *                       $ref: '#/components/schemas/Institution'
 *       404:
 *         description: Institution not found
 *       500:
 *         description: Internal server error
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    const { data: institution, error } = await supabase
      .from('institutions_new')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({
          success: false,
          error: 'Institution not found',
        });
      }
      throw error;
    }

    res.json({
      success: true,
      data: { institution },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/filters/options:
 *   get:
 *     summary: Get filter options (states, cities, types)
 *     tags: [Institutions]
 *     responses:
 *       200:
 *         description: Filter options retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     states:
 *                       type: array
 *                       items:
 *                         type: string
 *                     cities:
 *                       type: array
 *                       items:
 *                         type: string
 *                     types:
 *                       type: array
 *                       items:
 *                         type: string
 *       500:
 *         description: Internal server error
 */
router.get('/filters/options', async (req, res, next) => {
  try {
    // Get unique states
    const { data: states, error: statesError } = await supabase
      .from('institutions_new')
      .select('state')
      .not('state', 'is', null)
      .order('state');

    if (statesError) { throw statesError; }

    // Get unique cities
    const { data: cities, error: citiesError } = await supabase
      .from('institutions_new')
      .select('city')
      .not('city', 'is', null)
      .order('city');

    if (citiesError) { throw citiesError; }

    // Get unique types
    const { data: types, error: typesError } = await supabase
      .from('institutions_new')
      .select('type')
      .not('type', 'is', null)
      .order('type');

    if (typesError) { throw typesError; }

    // Remove duplicates and extract values
    const uniqueStates = [...new Set(states.map(s => s.state))];
    const uniqueCities = [...new Set(cities.map(c => c.city))];
    const uniqueTypes = [...new Set(types.map(t => t.type))];

    res.json({
      success: true,
      data: {
        states: uniqueStates,
        cities: uniqueCities,
        types: uniqueTypes,
      },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/state/{state}:
 *   get:
 *     summary: Get institutions by state
 *     tags: [Institutions]
 *     parameters:
 *       - in: path
 *         name: state
 *         required: true
 *         schema:
 *           type: string
 *         description: State name
 *     responses:
 *       200:
 *         description: Institutions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     institutions:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Institution'
 *       500:
 *         description: Internal server error
 */
router.get('/state/:state', async (req, res, next) => {
  try {
    const { state } = req.params;
    const { page = 1, limit = 20, type } = req.query;
    const offset = (page - 1) * limit;

    let query = supabase
      .from('institutions_new')
      .select('*')
      .eq('state', state)
      .order('name')
      .range(offset, offset + limit - 1);

    if (type) {
      query = query.eq('type', type);
    }

    const { data: institutions, error } = await query;

    if (error) {
      throw error;
    }

    // Get total count
    let countQuery = supabase
      .from('institutions_new')
      .select('*', { count: 'exact', head: true })
      .eq('state', state);

    if (type) { countQuery = countQuery.eq('type', type); }

    const { count } = await countQuery;

    res.json({
      success: true,
      data: {
        institutions,
        state,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count || 0,
          totalPages: Math.ceil((count || 0) / limit),
        },
      },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/city/{city}:
 *   get:
 *     summary: Get institutions by city
 *     tags: [Institutions]
 *     parameters:
 *       - in: path
 *         name: city
 *         required: true
 *         schema:
 *           type: string
 *         description: City name
 *     responses:
 *       200:
 *         description: Institutions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     institutions:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Institution'
 *       500:
 *         description: Internal server error
 */
router.get('/city/:city', async (req, res, next) => {
  try {
    const { city } = req.params;
    const { page = 1, limit = 20, type } = req.query;
    const offset = (page - 1) * limit;

    let query = supabase
      .from('institutions_new')
      .select('*')
      .eq('city', city)
      .order('name')
      .range(offset, offset + limit - 1);

    if (type) {
      query = query.eq('type', type);
    }

    const { data: institutions, error } = await query;

    if (error) {
      throw error;
    }

    // Get total count
    let countQuery = supabase
      .from('institutions_new')
      .select('*', { count: 'exact', head: true })
      .eq('city', city);

    if (type) { countQuery = countQuery.eq('type', type); }

    const { count } = await countQuery;

    res.json({
      success: true,
      data: {
        institutions,
        city,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count || 0,
          totalPages: Math.ceil((count || 0) / limit),
        },
      },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions:
 *   post:
 *     summary: Create new institution (Admin only)
 *     tags: [Institutions]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/Institution'
 *     responses:
 *       201:
 *         description: Institution created successfully
 *       403:
 *         description: Access denied
 *       500:
 *         description: Internal server error
 */
router.post('/', async (req, res, next) => {
  try {
    // Check if user is admin (you might want to implement role-based middleware)
    const { data: userProfile } = await supabase
      .from('users')
      .select('role')
      .eq('id', req.userId)
      .single();

    if (!userProfile || userProfile.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin privileges required.',
      });
    }

    const { error: validationError, value } = institutionSchemas.create.validate(req.body);
    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { data: institution, error } = await supabase
      .from('institutions_new')
      .insert({
        ...value,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    res.status(201).json({
      success: true,
      message: 'Institution created successfully',
      data: { institution },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/{id}:
 *   put:
 *     summary: Update institution (Admin only)
 *     tags: [Institutions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/Institution'
 *     responses:
 *       200:
 *         description: Institution updated successfully
 *       403:
 *         description: Access denied
 *       404:
 *         description: Institution not found
 *       500:
 *         description: Internal server error
 */
router.put('/:id', async (req, res, next) => {
  try {
    // Check if user is admin
    const { data: userProfile } = await supabase
      .from('users')
      .select('role')
      .eq('id', req.userId)
      .single();

    if (!userProfile || userProfile.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin privileges required.',
      });
    }

    const { id } = req.params;
    const { error: validationError, value } = institutionSchemas.update.validate(req.body);

    if (validationError) {
      return res.status(400).json({
        success: false,
        error: validationError.details[0].message,
      });
    }

    const { data: institution, error } = await supabase
      .from('institutions_new')
      .update({
        ...value,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      if (error.code === 'PGRST116') {
        return res.status(404).json({
          success: false,
          error: 'Institution not found',
        });
      }
      throw error;
    }

    res.json({
      success: true,
      message: 'Institution updated successfully',
      data: { institution },
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/{id}:
 *   delete:
 *     summary: Delete institution (Admin only)
 *     tags: [Institutions]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Institution deleted successfully
 *       403:
 *         description: Access denied
 *       500:
 *         description: Internal server error
 */
router.delete('/:id', async (req, res, next) => {
  try {
    // Check if user is admin
    const { data: userProfile } = await supabase
      .from('users')
      .select('role')
      .eq('id', req.userId)
      .single();

    if (!userProfile || userProfile.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Access denied. Admin privileges required.',
      });
    }

    const { id } = req.params;

    const { error } = await supabase
      .from('institutions_new')
      .delete()
      .eq('id', id);

    if (error) {
      throw error;
    }

    res.json({
      success: true,
      message: 'Institution deleted successfully',
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/institutions/search/popular:
 *   get:
 *     summary: Get popular/top institutions
 *     tags: [Institutions]
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *     responses:
 *       200:
 *         description: Popular institutions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     institutions:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/Institution'
 *       500:
 *         description: Internal server error
 */
router.get('/search/popular', async (req, res, next) => {
  try {
    const { limit = 10, type } = req.query;

    let query = supabase
      .from('institutions_new')
      .select('*')
      .order('name')
      .limit(parseInt(limit));

    if (type) {
      query = query.eq('type', type);
    }

    const { data: institutions, error } = await query;

    if (error) {
      throw error;
    }

    res.json({
      success: true,
      data: { institutions },
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
