/**
 * @swagger
 * components:
 *   schemas:
 *     User:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *           description: User ID
 *         email:
 *           type: string
 *           format: email
 *         phone_number:
 *           type: string
 *         role:
 *           type: string
 *           enum: [guide, scholar, aspirant]
 *         full_name:
 *           type: string
 *         created_at:
 *           type: string
 *           format: date-time
 * 
 *     GuideProfile:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         user_id:
 *           type: string
 *           format: uuid
 *         full_name:
 *           type: string
 *         designation:
 *           type: string
 *         current_institution:
 *           type: string
 *         areas_of_expertise:
 *           type: array
 *           items:
 *             type: string
 *         years_of_experience:
 *           type: string
 *         papers_published:
 *           type: string
 * 
 *     ScholarProfile:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         user_id:
 *           type: string
 *           format: uuid
 *         full_name:
 *           type: string
 *         phd_type:
 *           type: string
 *           enum: [Full Time, Part Time]
 *         phd_institution:
 *           type: string
 *         field_of_study:
 *           type: string
 * 
 *     Institution:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         name:
 *           type: string
 *         rank:
 *           type: integer
 *         state:
 *           type: string
 *         website:
 *           type: string
 *         logo_url:
 *           type: string
 * 
 *     Resource:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         Name:
 *           type: string
 *         Topic:
 *           type: string
 *         Link:
 *           type: string
 *         storage_provider:
 *           type: string
 * 
 *     AuthResponse:
 *       type: object
 *       properties:
 *         success:
 *           type: boolean
 *         message:
 *           type: string
 *         data:
 *           type: object
 *           properties:
 *             user:
 *               $ref: '#/components/schemas/User'
 *             session:
 *               type: object
 *               description: Supabase session object
 * 
 *     Error:
 *       type: object
 *       properties:
 *         success:
 *           type: boolean
 *           example: false
 *         error:
 *           type: string
 *           example: Error message description
 */
