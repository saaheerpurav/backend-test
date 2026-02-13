const express = require('express');
const { supabase } = require('../config/supabase');
const router = express.Router();

/**
 * @swagger
 * /api/resources:
 *   get:
 *     summary: Get all resources
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: List of resources retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Resource'
 *                 count:
 *                   type: integer
 *       500:
 *         description: Internal server error
 */
router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('resourcetable')
      .select('*')
      .order('Name', { ascending: true });

    if (error) {
      console.error('Error fetching resources:', error);
      return res.status(500).json({
        status: 'error',
        error: 'Failed to fetch resources',
      });
    }


    // // Transform the data to match the frontend Resource interface
    // const transformedResources = data.map(resource => ({
    //   id: resource.id,
    //   title: resource.Name,
    //   description: `${resource.Topic} - Educational Resource`,
    //   icon: "external-link", // Default icon for external resources
    //   url: resource.Link,
    //   topic: resource.Topic,
    //   isExternal: true
    // }));
    // Generate signed URLs for internal files
    const transformedResources = await Promise.all(data.map(async resource => {
      let url = resource.Link;
      if (
        resource.is_external === false &&
        resource.storage_provider === 'supabase' &&
        resource.file_path
      ) {
        // Generate signed URL (valid for 2 hours)
        const { data: signedUrlData, error: _signedUrlError } = await supabase
          .storage
          .from('resources')
          .createSignedUrl(resource.file_path, 60 * 60 * 2);
        if (signedUrlData?.signedUrl) { url = signedUrlData.signedUrl; }
      }
      return {
        id: resource.id,
        title: resource.Name,
        description: `${resource.Topic} - Educational Resource`,
        icon: "external-link",
        url,
        category: resource.Topic,
        isExternal: resource.is_external,
      };
    }));

    res.json({
      status: 'success',
      data: transformedResources,
      count: transformedResources.length,
    });

  } catch (error) {
    console.error('Resources API error:', error);
    res.status(500).json({
      status: 'error',
      error: 'Internal server error',
    });
  }
});

/**
 * @swagger
 * /api/resources/topics:
 *   get:
 *     summary: Get unique resource topics
 *     tags: [Resources]
 *     responses:
 *       200:
 *         description: List of topics retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: success
 *                 data:
 *                   type: array
 *                   items:
 *                     type: string
 *                 count:
 *                   type: integer
 *       500:
 *         description: Internal server error
 */
router.get('/topics', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('resourcetable')
      .select('Topic')
      .order('Topic', { ascending: true });

    if (error) {
      console.error('Error fetching resource topics:', error);
      return res.status(500).json({
        status: 'error',
        error: 'Failed to fetch resource topics',
      });
    }

    // Get unique topics
    const uniqueTopics = [...new Set(data.map(item => item.Topic))].filter(Boolean);

    res.json({
      status: 'success',
      data: uniqueTopics,
      count: uniqueTopics.length,
    });

  } catch (error) {
    console.error('Resource topics API error:', error);
    res.status(500).json({
      status: 'error',
      error: 'Internal server error',
    });
  }
});

module.exports = router;