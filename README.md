# MentorEDGE Backend API

A comprehensive Node.js + Express.js backend for the MentorEDGE platform, providing authentication, user management, payment processing, wallet operations, and institution data management.

## 🏗️ Architecture

- **Backend**: Node.js + Express.js
- **Database**: Supabase (PostgreSQL)
- **Authentication**: JWT + Supabase Auth
- **Payment Gateway**: Razorpay
- **Validation**: Joi
- **Security**: Helmet, CORS, Rate Limiting

## 📁 Project Structure

```
backend/
├── config/
│   └── supabase.js          # Supabase client configuration
├── middleware/
│   ├── auth.js              # JWT authentication middleware
│   └── errorHandler.js      # Global error handling
├── routes/
│   ├── auth.js              # Authentication endpoints
│   ├── users.js             # User management
│   ├── wallet.js            # Wallet operations
│   ├── payments.js          # Payment processing
│   └── institutions.js      # Institution data
├── validation/
│   └── schemas.js           # Joi validation schemas
├── package.json             # Dependencies and scripts
├── server.js                # Main server file
└── README.md                # This file
```

## 🚀 Setup Instructions

### 1. Install Dependencies

```bash
cd backend
npm install
```

### 2. Environment Configuration

Create a `.env` file in the backend directory:

```env
# Server Configuration
PORT=5000
NODE_ENV=development
ALLOWED_ORIGINS=http://localhost:8081,exp://localhost:19000

# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100

# Supabase Configuration
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key



# Razorpay Configuration
RAZORPAY_KEY_ID=your_razorpay_key_id
RAZORPAY_KEY_SECRET=your_razorpay_key_secret
RAZORPAY_WEBHOOK_SECRET=your_razorpay_webhook_secret

# AI Chat Assistant (required for in-app chatbot)
OPENAI_API_KEY=your_openai_api_key_here
```

### 3. Database Setup

Ensure your Supabase database has the following tables:

#### Users & Authentication
- `user_profiles` - User profile information
- `guide_profiles` - Guide-specific data
- `scholar_profiles` - Scholar-specific data
- `aspirant_profiles` - Aspirant-specific data

#### Wallet & Payments
- `user_wallets` - User wallet balances
- `wallet_transactions` - Transaction history
- `cashout_requests` - Cashout requests
- `payment_orders` - Razorpay orders
- `payments` - Payment records

#### Institutions
- `institutions` - University/college data

### 4. Start the Server

```bash
# Development mode
npm run dev

or

node server.js

# Production mode
npm start
```

The server will start on `http://localhost:5000`

## 📚 API Documentation

### Authentication Endpoints (`/api/auth`)

#### POST `/api/auth/send-otp`
Send OTP for authentication (phone or email).

**Request Body:**
```json
{
  "type": "phone",
  "phone": "+919876543210"
}
```
OR
```json
{
  "type": "email",
  "email": "user@example.com"
}
```

**Response:**
```json
{
  "success": true,
  "message": "OTP sent to your phone",
  "data": {
    "contact_method": "phone",
    "masked_contact": "+91***3210"
  }
}
```

#### POST `/api/auth/verify-otp`
Verify OTP and authenticate user.

**Request Body:**
```json
{
  "type": "phone",
  "phone": "+919876543210",
  "token": "123456"
}
```
OR
```json
{
  "type": "email",
  "email": "user@example.com",
  "token": "123456"
}
```

**Response:**
```json
{
  "success": true,
  "message": "OTP verified successfully",
  "data": {
    "user": {...},
    "session": {...},
    "is_new_user": true,
    "needs_role_selection": true,
    "user_profile": null
  }
}
```

#### POST `/api/auth/signup`
Create a new user account.

**Request Body:**
```json
{
  "email": "user@example.com",
  "password": "password123",
  "confirmPassword": "password123"
}
```

#### POST `/api/auth/signin`
Sign in an existing user.

**Request Body:**
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

#### POST `/api/auth/signout`
Sign out the current user.

#### POST `/api/auth/refresh`
Refresh the access token.

#### POST `/api/auth/forgot-password`
Send password reset email.

#### POST `/api/auth/reset-password`
Reset password with token.

### User Management (`/api/users`)

#### GET `/api/users/profile`
Get current user's profile.

#### PUT `/api/users/profile`
Update user profile.

#### POST `/api/users/onboarding`
Complete user onboarding process.

#### GET `/api/users/guides`
Get list of available guides.

### Wallet Operations (`/api/wallet`)

#### GET `/api/wallet/balance`
Get current wallet balance.

#### POST `/api/wallet/credit`
Credit amount to wallet.

#### GET `/api/wallet/transactions`
Get transaction history.

#### POST `/api/wallet/cashout`
Request cashout.

### Payment Processing (`/api/payments`)

#### POST `/api/payments/create-order`
Create Razorpay payment order.

**Request Body:**
```json
{
  "amount": 100.00,
  "currency": "INR",
  "receipt": "order_001"
}
```

#### POST `/api/payments/verify`
Verify Razorpay payment.

**Request Body:**
```json
{
  "razorpay_order_id": "order_xxx",
  "razorpay_payment_id": "pay_xxx",
  "razorpay_signature": "signature_xxx"
}
```

#### GET `/api/payments/orders`
Get user's payment orders.

#### POST `/api/payments/webhook`
Handle Razorpay webhooks (public endpoint).

### Institution Data (`/api/institutions`)

#### GET `/api/institutions`
Get institutions with filtering and pagination.

**Query Parameters:**
- `page` - Page number (default: 1)
- `limit` - Items per page (default: 20)
- `type` - Institution type filter
- `state` - State filter
- `city` - City filter
- `search` - Search term

#### GET `/api/institutions/:id`
Get specific institution by ID.

#### GET `/api/institutions/filters/options`
Get available filter options (states, cities, types).

#### GET `/api/institutions/state/:state`
Get institutions by state.

#### GET `/api/institutions/city/:city`
Get institutions by city.

## 🛡️ Security Features

- **Helmet**: Security headers
- **CORS**: Cross-origin resource sharing
- **Rate Limiting**: API rate limiting
- **JWT Authentication**: Secure token-based auth
- **Input Validation**: Joi schema validation
- **Error Handling**: Comprehensive error responses

## 🔧 Environment Variables

| Variable                    | Description          | Required                  |
| --------------------------- | -------------------- | ------------------------- |
| `PORT`                      | Server port          | No (default: 5000)        |
| `NODE_ENV`                  | Environment          | No (default: development) |
| `ALLOWED_ORIGINS`           | CORS allowed origins | Yes                       |
| `SUPABASE_URL`              | Supabase project URL | Yes                       |
| `SUPABASE_ANON_KEY`         | Supabase anon key    | Yes                       |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service key | Yes                       |

| `RAZORPAY_KEY_ID` | Razorpay key ID | Yes |
| `RAZORPAY_KEY_SECRET` | Razorpay key secret | Yes |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay webhook secret | Yes |

## 🚨 Error Handling

The API uses consistent error response format:

```json
{
  "success": false,
  "error": "Error message",
  "details": "Additional error details (in development)"
}
```

Common HTTP status codes:
- `200` - Success
- `201` - Created
- `400` - Bad Request
- `401` - Unauthorized
- `403` - Forbidden
- `404` - Not Found
- `429` - Too Many Requests
- `500` - Internal Server Error

## 📊 Health Check

GET `/health` - Returns server status and uptime information.

## 🔄 Migration from Supabase Edge Functions

This backend replaces the following Supabase Edge Functions:
- `create-razorpay-order` → `/api/payments/create-order`
- `verify-payment` → `/api/payments/verify`
- `get-institutions` → `/api/institutions`
- `wallet-operations` → `/api/wallet/*`

## 🛠️ Development

### Available Scripts

- `npm start` - Start production server
- `npm run dev` - Start development server with nodemon
- `npm test` - Run tests (if configured)

### Code Structure

- **Routes**: Handle HTTP requests and responses
- **Middleware**: Authentication and error handling
- **Validation**: Input validation with Joi schemas
- **Config**: Database and service configurations

## 🔮 Future Enhancements

- [ ] API documentation with Swagger/OpenAPI
- [ ] Unit and integration tests
- [ ] Database migrations
- [ ] Caching with Redis
- [ ] File upload handling
- [ ] Email service integration
- [ ] Admin dashboard APIs
- [ ] Analytics and reporting endpoints

## 📝 License

This project is part of the MentorEDGE platform.
