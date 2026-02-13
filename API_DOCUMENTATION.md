# MentorEDGE API Documentation

A comprehensive REST API for the MentorEDGE platform providing authentication, user management, payment processing, wallet operations, and institution data management.

## 📋 Table of Contents

- [Base URL](#base-url)
- [Authentication](#authentication)
- [Response Format](#response-format)
- [Error Handling](#error-handling)
- [Rate Limiting](#rate-limiting)
- [Authentication Endpoints](#authentication-endpoints)
- [User Management Endpoints](#user-management-endpoints)
- [Wallet Operations Endpoints](#wallet-operations-endpoints)
- [Payment Processing Endpoints](#payment-processing-endpoints)
- [Institution Management Endpoints](#institution-management-endpoints)
- [Status Codes](#status-codes)
- [Postman Collection](#postman-collection)

## Base URL

```
Development: http://localhost:5000
Production: https://your-api-domain.com
```

## Authentication

Most endpoints require authentication via Supabase JWT tokens in the Authorization header:

```http
Authorization: Bearer <your_supabase_jwt_token>
```

Tokens are obtained through the sign-in endpoint from Supabase authentication and should be stored securely on the client side. These tokens are automatically validated by Supabase's authentication system.

## Response Format

All API responses follow a consistent format:

### Success Response
```json
{
  "success": true,
  "message": "Optional success message",
  "data": {
    // Response data object
  }
}
```

### Error Response
```json
{
  "success": false,
  "error": "Error message",
  "details": "Additional error details (development only)"
}
```

## Error Handling

| Status Code | Description |
|-------------|-------------|
| 200 | Success |
| 201 | Created |
| 400 | Bad Request - Invalid input |
| 401 | Unauthorized - Invalid or missing token |
| 403 | Forbidden - Insufficient permissions |
| 404 | Not Found - Resource doesn't exist |
| 429 | Too Many Requests - Rate limit exceeded |
| 500 | Internal Server Error |

## Rate Limiting

- **Window**: 15 minutes
- **Max Requests**: 100 per IP
- **Headers**: Rate limit info included in response headers

---

# Authentication Endpoints

Base path: `/api/auth`

## POST /api/auth/send-otp

Send OTP to phone or email for authentication.

### Request Body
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

### Validation Rules
- `type`: "phone" or "email" (required)
- `phone`: Required when type is "phone", format: +91XXXXXXXXXX
- `email`: Required when type is "email", must be valid email address

### Success Response (200)
```json
{
  "success": true,
  "message": "OTP sent successfully to phone number",
  "data": {
    "sent_to": "+919876543210",
    "type": "phone"
  }
}
```

---

## POST /api/auth/verify-otp

Verify OTP and authenticate user.

### Request Body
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

### Validation Rules
- `type`: "phone" or "email" (required)
- `phone`: Required when type is "phone"
- `email`: Required when type is "email"
- `token`: 6-digit OTP (required)

### Success Response (200)
```json
{
  "success": true,
  "message": "OTP verified successfully",
  "data": {
    "user": {
      "id": "uuid-string",
      "email": "user@example.com",
      "phone": "+919876543210",
      "role": "scholar",
      "profile": {
        "name": "John Doe",
        "institution_id": "inst-uuid"
      }
    },
    "token": "jwt_token_string",
    "expires_in": "7d",
    "is_new_user": false,
    "needs_onboarding": false
  }
}
```

### Error Responses
```json
// 401 - Invalid OTP
{
  "success": false,
  "error": "Invalid OTP"
}
```

---

## POST /api/auth/select-role

Set user role after OTP verification (for new users).

### Headers
```http
Authorization: Bearer <token>
```

### Request Body
```json
{
  "role": "scholar"
}
```

### Validation Rules
- `role`: "scholar", "guide", or "aspirant" (required)

### Success Response (200)
```json
{
  "success": true,
  "message": "Role selected successfully",
  "data": {
    "profile": {
      "id": "uuid-string",
      "role": "scholar",
      "updated_at": "2023-01-01T00:00:00.000Z"
    }
  }
}
```

---

## POST /api/auth/complete-onboarding

Complete user onboarding with profile information.

### Headers
```http
Authorization: Bearer <token>
```

### Request Body
```json
{
  "role": "guide",
  "name": "Dr. John Doe",
  "phone": "9876543210",
  "institution_id": "institution-uuid",
  "experience_years": 5,
  "expertise_areas": ["Machine Learning", "Data Science"],
  "research_interests": ["AI", "Computer Vision"],
  "current_position": "Senior Researcher",
  "bio": "Experienced researcher in AI"
}
```

### Validation Rules
- `role`: "scholar", "guide", or "aspirant" (required)
- `name`: 2-100 characters (required)
- `phone`: 10 digits (required)
- `institution_id`: Valid UUID (required)
- `experience_years`: Required for guides, optional for others
- `expertise_areas`: Required for guides (min 1 item)
- `research_interests`: Required (min 1 item)
- `current_position`: Max 200 characters (optional)
- `bio`: Max 500 characters (optional)

### Success Response (200)
```json
{
  "success": true,
  "message": "Onboarding completed successfully",
  "data": {
    "profile": {
      // Complete profile object
    }
  }
}
```

---

## POST /api/auth/signout

Sign out the current user.

### Headers
```http
Authorization: Bearer <token>
```

### Success Response (200)
```json
{
  "success": true,
  "message": "Sign out successful"
}
```

---

## POST /api/auth/refresh

Refresh the access token.

### Headers
```http
Authorization: Bearer <refresh_token>
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "token": "new_jwt_token_string",
    "expires_in": "7d"
  }
}
```

---

## POST /api/auth/forgot-password

Send password reset email.

### Request Body
```json
{
  "email": "user@example.com"
}
```

### Success Response (200)
```json
{
  "success": true,
  "message": "Password reset email sent"
}
```

---

## POST /api/auth/reset-password

Reset password using reset token.

### Request Body
```json
{
  "token": "reset_token_from_email",
  "newPassword": "newpassword123",
  "confirmPassword": "newpassword123"
}
```

### Success Response (200)
```json
{
  "success": true,
  "message": "Password reset successful"
}
```

---

# User Management Endpoints

Base path: `/api/users`
**Authentication Required**: Yes

## GET /api/users/profile

Get current user's profile information.

### Headers
```http
Authorization: Bearer <token>
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "profile": {
      "user_id": "uuid-string",
      "email": "user@example.com",
      "role": "guide",
      "name": "John Doe",
      "phone": "1234567890",
      "institution_id": "institution-uuid",
      "institution": {
        "name": "MIT",
        "city": "Cambridge",
        "state": "Massachusetts"
      },
      "experience_years": 5,
      "expertise_areas": ["Machine Learning", "Data Science"],
      "research_interests": ["AI", "Computer Vision"],
      "current_position": "Senior Researcher",
      "bio": "Experienced researcher in AI",
      "created_at": "2023-01-01T00:00:00.000Z",
      "updated_at": "2023-01-01T00:00:00.000Z"
    }
  }
}
```

---

## PUT /api/users/profile

Update user profile information.

### Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Request Body
```json
{
  "name": "Updated Name",
  "phone": "9876543210",
  "bio": "Updated bio information",
  "experience_years": 6,
  "expertise_areas": ["AI", "Machine Learning", "Deep Learning"],
  "current_position": "Lead Researcher"
}
```

### Validation Rules
- `name`: 2-100 characters (optional)
- `phone`: 10 digits (optional)
- `bio`: Max 500 characters (optional)
- `experience_years`: 0-50 (optional)
- `expertise_areas`: Array of strings (optional)
- `current_position`: Max 200 characters (optional)

### Success Response (200)
```json
{
  "success": true,
  "message": "Profile updated successfully",
  "data": {
    "profile": {
      // Updated profile object
    }
  }
}
```

---

## POST /api/users/onboarding

Complete user onboarding process.

### Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Request Body
```json
{
  "role": "guide",
  "name": "John Doe",
  "phone": "1234567890",
  "institution_id": "institution-uuid",
  "experience_years": 5,
  "expertise_areas": ["Machine Learning", "Data Science"],
  "research_interests": ["AI", "Computer Vision"],
  "current_position": "Senior Researcher",
  "bio": "Experienced researcher in AI"
}
```

### Validation Rules
- `role`: "scholar", "guide", or "aspirant" (required)
- `name`: 2-100 characters (required)
- `phone`: 10 digits (required)
- `institution_id`: Valid UUID (required)
- `experience_years`: Required for guides, optional for others
- `expertise_areas`: Required for guides (min 1 item)
- `research_interests`: Required (min 1 item)
- `current_position`: Max 200 characters (optional)
- `bio`: Max 500 characters (optional)

### Success Response (201)
```json
{
  "success": true,
  "message": "Onboarding completed successfully",
  "data": {
    "profile": {
      // Complete profile object
    }
  }
}
```

---

## GET /api/users/guides

Get list of available guides with pagination.

### Headers
```http
Authorization: Bearer <token>
```

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 10, max: 50)
- `expertise`: Filter by expertise area
- `institution`: Filter by institution ID
- `experience_min`: Minimum experience years
- `search`: Search in name or bio

### Example Request
```
GET /api/users/guides?page=1&limit=10&expertise=Machine%20Learning&experience_min=3
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "guides": [
      {
        "user_id": "guide-uuid",
        "name": "Dr. Jane Smith",
        "bio": "AI researcher with 10 years experience",
        "experience_years": 10,
        "expertise_areas": ["Machine Learning", "AI"],
        "current_position": "Professor",
        "institution": {
          "name": "Stanford University",
          "city": "Stanford",
          "state": "California"
        },
        "rating": 4.8,
        "total_sessions": 150
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 25,
      "totalPages": 3
    }
  }
}
```

---

# Wallet Operations Endpoints

Base path: `/api/wallet`
**Authentication Required**: Yes

## GET /api/wallet/balance

Get current user's wallet balance.

### Headers
```http
Authorization: Bearer <token>
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "balance": 1250.75,
    "currency": "INR",
    "last_updated": "2023-01-01T12:00:00.000Z"
  }
}
```

---

## POST /api/wallet/credit

Credit amount to user's wallet.

### Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Request Body
```json
{
  "amount": 500.00,
  "description": "Payment for mentorship session",
  "session_id": "session-uuid-optional"
}
```

### Validation Rules
- `amount`: Positive number (required)
- `description`: Required
- `session_id`: Valid UUID (optional)

### Success Response (200)
```json
{
  "success": true,
  "message": "Wallet credited successfully",
  "data": {
    "transaction": {
      "id": "transaction-uuid",
      "amount": 500.00,
      "type": "credit",
      "description": "Payment for mentorship session",
      "balance_after": 1750.75,
      "created_at": "2023-01-01T12:00:00.000Z"
    }
  }
}
```

---

## GET /api/wallet/transactions

Get user's wallet transaction history.

### Headers
```http
Authorization: Bearer <token>
```

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 10, max: 50)
- `type`: Filter by transaction type ("credit", "debit")
- `start_date`: Filter from date (ISO format)
- `end_date`: Filter to date (ISO format)

### Example Request
```
GET /api/wallet/transactions?page=1&limit=20&type=credit
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "transactions": [
      {
        "id": "transaction-uuid",
        "amount": 500.00,
        "type": "credit",
        "description": "Payment for mentorship session",
        "balance_after": 1750.75,
        "session_id": "session-uuid",
        "created_at": "2023-01-01T12:00:00.000Z"
      },
      {
        "id": "transaction-uuid-2",
        "amount": 200.00,
        "type": "debit",
        "description": "Cashout request",
        "balance_after": 1550.75,
        "created_at": "2023-01-01T10:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 45,
      "totalPages": 3
    },
    "summary": {
      "total_credits": 2500.00,
      "total_debits": 750.00,
      "net_amount": 1750.00
    }
  }
}
```

---

## POST /api/wallet/cashout

Request cashout from wallet.

### Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Request Body (UPI)
```json
{
  "amount": 1000.00,
  "payout_method": "upi",
  "upi_id": "user@paytm"
}
```

### Request Body (Card/Bank)
```json
{
  "amount": 1000.00,
  "payout_method": "card",
  "card_number": "1234567890123456",
  "card_holder_name": "John Doe",
  "ifsc_code": "HDFC0001234",
  "bank_account": "1234567890"
}
```

### Validation Rules
- `amount`: Positive number (required)
- `payout_method`: "upi" or "card" (required)
- For UPI: `upi_id` required
- For Card: `card_number` (16 digits), `card_holder_name`, `ifsc_code`, `bank_account` required

### Success Response (201)
```json
{
  "success": true,
  "message": "Cashout request submitted successfully",
  "data": {
    "cashout_request": {
      "id": "cashout-uuid",
      "amount": 1000.00,
      "payout_method": "upi",
      "status": "pending",
      "upi_id": "user@paytm",
      "estimated_processing_time": "1-2 business days",
      "created_at": "2023-01-01T12:00:00.000Z"
    }
  }
}
```

---

## GET /api/wallet/cashout-requests

Get user's cashout request history.

### Headers
```http
Authorization: Bearer <token>
```

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 10)
- `status`: Filter by status ("pending", "processing", "completed", "failed")

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "cashout_requests": [
      {
        "id": "cashout-uuid",
        "amount": 1000.00,
        "payout_method": "upi",
        "status": "completed",
        "upi_id": "user@paytm",
        "processed_at": "2023-01-01T14:00:00.000Z",
        "created_at": "2023-01-01T12:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 5,
      "totalPages": 1
    }
  }
}
```

---

# Payment Processing Endpoints

Base path: `/api/payments`

## POST /api/payments/create-order

Create a Razorpay payment order.

### Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Request Body
```json
{
  "amount": 100.00,
  "currency": "INR",
  "receipt": "order_001",
  "notes": {
    "session_id": "session-uuid",
    "user_id": "user-uuid"
  }
}
```

### Validation Rules
- `amount`: Positive number (required)
- `currency`: Default "INR" (optional)
- `receipt`: Optional
- `notes`: Object (optional)

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "order": {
      "id": "order_xxxxx",
      "entity": "order",
      "amount": 10000,
      "amount_paid": 0,
      "amount_due": 10000,
      "currency": "INR",
      "receipt": "order_001",
      "status": "created",
      "attempts": 0,
      "notes": {
        "session_id": "session-uuid",
        "user_id": "user-uuid"
      },
      "created_at": 1640995200
    }
  }
}
```

---

## POST /api/payments/verify

Verify Razorpay payment signature.

### Headers
```http
Authorization: Bearer <token>
Content-Type: application/json
```

### Request Body
```json
{
  "razorpay_order_id": "order_xxxxx",
  "razorpay_payment_id": "pay_xxxxx",
  "razorpay_signature": "signature_string"
}
```

### Validation Rules
- All fields are required strings

### Success Response (200)
```json
{
  "success": true,
  "message": "Payment verified successfully",
  "data": {
    "payment_id": "pay_xxxxx",
    "order_id": "order_xxxxx",
    "status": "verified"
  }
}
```

### Error Response (400)
```json
{
  "success": false,
  "error": "Invalid payment signature"
}
```

---

## GET /api/payments/orders

Get user's payment orders with pagination.

### Headers
```http
Authorization: Bearer <token>
```

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 10)
- `status`: Filter by status ("created", "paid", "failed")

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "orders": [
      {
        "id": "order_xxxxx",
        "amount": 100.00,
        "currency": "INR",
        "status": "paid",
        "receipt": "order_001",
        "payment_id": "pay_xxxxx",
        "payment_method": "card",
        "created_at": "2023-01-01T12:00:00.000Z",
        "updated_at": "2023-01-01T12:05:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 15,
      "totalPages": 2
    }
  }
}
```

---

## GET /api/payments/order/:id

Get specific order details.

### Headers
```http
Authorization: Bearer <token>
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "order": {
      "id": "order_xxxxx",
      "amount": 100.00,
      "currency": "INR",
      "status": "paid",
      "receipt": "order_001",
      "payment_id": "pay_xxxxx",
      "payment_method": "card",
      "created_at": "2023-01-01T12:00:00.000Z",
      "updated_at": "2023-01-01T12:05:00.000Z",
      "payments": [
        {
          "id": "pay_xxxxx",
          "amount": 100.00,
          "method": "card",
          "status": "captured",
          "created_at": "2023-01-01T12:05:00.000Z"
        }
      ]
    }
  }
}
```

---

## POST /api/payments/webhook

Handle Razorpay payment webhooks (Public endpoint).

### Headers
```http
X-Razorpay-Signature: webhook_signature
Content-Type: application/json
```

### Request Body
```json
{
  "entity": "event",
  "account_id": "acc_xxxxx",
  "event": "payment.captured",
  "contains": ["payment"],
  "payload": {
    "payment": {
      "entity": {
        "id": "pay_xxxxx",
        "amount": 10000,
        "currency": "INR",
        "status": "captured",
        "order_id": "order_xxxxx",
        "method": "card"
      }
    }
  },
  "created_at": 1640995200
}
```

### Success Response (200)
```json
{
  "success": true
}
```

---

# Institution Management Endpoints

Base path: `/api/institutions`

## GET /api/institutions

Get institutions with pagination and filtering.

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 20, max: 100)
- `type`: Institution type ("university", "college", "institute", "school")
- `state`: State filter
- `city`: City filter
- `search`: Search in name, city, or state
- `sort`: Sort field ("name", "type", "city", "state", "created_at")

### Example Request
```
GET /api/institutions?page=1&limit=20&type=university&state=California&search=stanford
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "institutions": [
      {
        "id": "institution-uuid",
        "name": "Stanford University",
        "type": "university",
        "city": "Stanford",
        "state": "California",
        "country": "USA",
        "website": "https://stanford.edu",
        "description": "Leading research university",
        "address": "450 Serra Mall, Stanford, CA",
        "contact_email": "info@stanford.edu",
        "contact_phone": "+1-650-723-2300",
        "established_year": 1885,
        "accreditation": "WASC",
        "ranking": 2,
        "created_at": "2023-01-01T00:00:00.000Z",
        "updated_at": "2023-01-01T00:00:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 50,
      "totalPages": 3
    }
  }
}
```

---

## GET /api/institutions/:id

Get specific institution by ID.

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "institution": {
      "id": "institution-uuid",
      "name": "Stanford University",
      "type": "university",
      "city": "Stanford",
      "state": "California",
      "country": "USA",
      "website": "https://stanford.edu",
      "description": "Leading research university known for innovation",
      "address": "450 Serra Mall, Stanford, CA 94305",
      "contact_email": "info@stanford.edu",
      "contact_phone": "+1-650-723-2300",
      "established_year": 1885,
      "accreditation": "WASC",
      "ranking": 2,
      "created_at": "2023-01-01T00:00:00.000Z",
      "updated_at": "2023-01-01T00:00:00.000Z"
    }
  }
}
```

### Error Response (404)
```json
{
  "success": false,
  "error": "Institution not found"
}
```

---

## GET /api/institutions/filters/options

Get available filter options for institutions.

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "states": [
      "California",
      "Massachusetts",
      "New York",
      "Texas"
    ],
    "cities": [
      "Cambridge",
      "Stanford",
      "New York",
      "Austin"
    ],
    "types": [
      "university",
      "college",
      "institute",
      "school"
    ]
  }
}
```

---

## GET /api/institutions/state/:state

Get institutions by state.

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 20)
- `type`: Institution type filter

### Example Request
```
GET /api/institutions/state/California?type=university&page=1&limit=10
```

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "institutions": [
      // Array of institutions in California
    ],
    "state": "California",
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 25,
      "totalPages": 3
    }
  }
}
```

---

## GET /api/institutions/city/:city

Get institutions by city.

### Query Parameters
- `page`: Page number (default: 1)
- `limit`: Items per page (default: 20)
- `type`: Institution type filter

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "institutions": [
      // Array of institutions in the city
    ],
    "city": "Cambridge",
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 5,
      "totalPages": 1
    }
  }
}
```

---

## GET /api/institutions/search/popular

Get popular/top institutions.

### Query Parameters
- `limit`: Number of institutions (default: 10, max: 50)
- `type`: Institution type filter

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "institutions": [
      // Array of popular institutions
    ]
  }
}
```

---

## GET /api/institutions/stats

Get institution statistics.

### Success Response (200)
```json
{
  "success": true,
  "data": {
    "totalInstitutions": 1250,
    "byType": {
      "university": 450,
      "college": 600,
      "institute": 150,
      "school": 50
    },
    "topStates": {
      "California": 125,
      "Texas": 98,
      "New York": 87,
      "Florida": 76,
      "Illinois": 65
    }
  }
}
```

---

## POST /api/institutions

Create new institution (Admin only).

### Headers
```http
Authorization: Bearer <admin_token>
Content-Type: application/json
```

### Request Body
```json
{
  "name": "New University",
  "type": "university",
  "city": "Boston",
  "state": "Massachusetts",
  "country": "USA",
  "website": "https://newuniversity.edu",
  "description": "A new innovative university",
  "address": "123 Education St, Boston, MA",
  "contact_email": "info@newuniversity.edu",
  "contact_phone": "+1-617-555-0123",
  "established_year": 2023,
  "accreditation": "NECHE"
}
```

### Validation Rules
- `name`: Required
- `type`: "university", "college", "institute", or "school" (required)
- `city`: Required
- `state`: Required
- `country`: Default "India"
- `website`: Valid URI (optional)
- `contact_email`: Valid email (optional)
- `established_year`: 1800 to current year (optional)

### Success Response (201)
```json
{
  "success": true,
  "message": "Institution created successfully",
  "data": {
    "institution": {
      // Complete institution object
    }
  }
}
```

### Error Response (403)
```json
{
  "success": false,
  "error": "Access denied. Admin privileges required."
}
```

---

## PUT /api/institutions/:id

Update institution (Admin only).

### Headers
```http
Authorization: Bearer <admin_token>
Content-Type: application/json
```

### Request Body
```json
{
  "name": "Updated University Name",
  "description": "Updated description",
  "ranking": 15
}
```

### Success Response (200)
```json
{
  "success": true,
  "message": "Institution updated successfully",
  "data": {
    "institution": {
      // Updated institution object
    }
  }
}
```

---

## DELETE /api/institutions/:id

Delete institution (Admin only).

### Headers
```http
Authorization: Bearer <admin_token>
```

### Success Response (200)
```json
{
  "success": true,
  "message": "Institution deleted successfully"
}
```

---

# Status Codes

| Code | Status | Description |
|------|--------|-------------|
| 200 | OK | Request successful |
| 201 | Created | Resource created successfully |
| 400 | Bad Request | Invalid request data |
| 401 | Unauthorized | Authentication required |
| 403 | Forbidden | Insufficient permissions |
| 404 | Not Found | Resource not found |
| 409 | Conflict | Resource already exists |
| 422 | Unprocessable Entity | Validation error |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Server Error | Server error |

---

# Postman Collection

You can import this Postman collection to test all endpoints:

```json
{
  "info": {
    "name": "MentorEDGE API",
    "description": "Complete API collection for MentorEDGE platform",
    "version": "1.0.0"
  },
  "auth": {
    "type": "bearer",
    "bearer": [
      {
        "key": "token",
        "value": "{{jwt_token}}",
        "type": "string"
      }
    ]
  },
  "variable": [
    {
      "key": "base_url",
      "value": "http://localhost:5000",
      "type": "string"
    },
    {
      "key": "jwt_token",
      "value": "",
      "type": "string"
    }
  ]
}
```

## Environment Variables

Set these variables in your Postman environment:

- `base_url`: Your API base URL
- `jwt_token`: JWT token obtained from login

---

# SDK/Client Libraries

For easier integration, consider using these client libraries:

## JavaScript/Node.js
```javascript
const MentorEDGEAPI = require('@mentoredge/api-client');

const client = new MentorEDGEAPI({
  baseURL: 'https://api.mentoredge.com',
  apiKey: 'your-api-key'
});

// Example usage
const user = await client.auth.signIn({
  email: 'user@example.com',
  password: 'password123'
});
```

## React Native
```javascript
import { MentorEDGEClient } from '@mentoredge/react-native-sdk';

const client = new MentorEDGEClient({
  baseURL: 'https://api.mentoredge.com'
});

// Hooks for React Native
const { user, signIn, signOut } = useMentorEDGEAuth();
const { balance, transactions } = useMentorEDGEWallet();
```

---

For more information or support, please contact the development team or refer to the implementation guides.
