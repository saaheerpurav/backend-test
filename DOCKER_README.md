# MentorEDGE Backend Docker Setup

This directory contains the Docker configuration for the MentorEDGE backend API server.

## 🐳 Docker Files Overview

- **`Dockerfile`** - Multi-stage Docker image definition
- **`.dockerignore`** - Files to exclude from Docker build context
- **`docker-compose.yml`** - Docker Compose configuration for easy development
- **`healthcheck.js`** - Health check script for container monitoring
- **`.env.template`** - Environment variables template
- **`docker-manager.sh`** - Unix/Linux Docker management script
- **`docker-manager.bat`** - Windows Docker management script

## 🚀 Quick Start

### Prerequisites

1. **Docker Desktop** installed and running
2. **Environment file** set up with your actual values

### Setup Steps

1. **Create environment file:**
   ```bash
   cp .env.template .env
   # Edit .env with your actual values
   ```

2. **Build and run with Docker Compose:**
   ```bash
   docker-compose up -d
   ```

3. **Or use the management scripts:**

   **On Windows:**
   ```batch
   docker-manager.bat deploy
   ```

   **On Unix/Linux/macOS:**
   ```bash
   chmod +x docker-manager.sh
   ./docker-manager.sh deploy
   ```

4. **Test the deployment:**
   ```bash
   curl http://localhost:5000/health
   ```

## 📋 Management Commands

### Using Docker Compose

```bash
# Start services
docker-compose up -d

# View logs
docker-compose logs -f

# Stop services
docker-compose down

# Rebuild and restart
docker-compose up --build -d

# Remove everything (including volumes)
docker-compose down -v
```

### Using Management Scripts

#### Windows (`docker-manager.bat`)

```batch
# Deploy (build + run)
docker-manager.bat deploy

# Show logs
docker-manager.bat logs

# Check health
docker-manager.bat health

# Restart container
docker-manager.bat restart

# Clean up everything
docker-manager.bat clean
```

#### Unix/Linux/macOS (`docker-manager.sh`)

```bash
# Make script executable
chmod +x docker-manager.sh

# Deploy (build + run)
./docker-manager.sh deploy

# Show logs
./docker-manager.sh logs

# Check health
./docker-manager.sh health

# Restart container
./docker-manager.sh restart

# Clean up everything
./docker-manager.sh clean
```

### Using npm Scripts

```bash
# Build Docker image
npm run docker:build

# Run container
npm run docker:run

# Run in background
npm run docker:run-detached

# View logs
npm run docker:logs

# Stop container
npm run docker:stop

# Remove container
npm run docker:remove

# Access container shell
npm run docker:shell
```

## 🔧 Configuration

### Environment Variables

Copy `.env.template` to `.env` and configure:

```env
# Application
NODE_ENV=production
PORT=5000

# Supabase
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
SUPABASE_ANON_KEY=your_anon_key

# Payment Gateway
RAZORPAY_KEY_ID=your_razorpay_key_id
RAZORPAY_KEY_SECRET=your_razorpay_key_secret



# Rate Limiting
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100

# CORS
ALLOWED_ORIGINS=https://your-frontend-domain.com
```

### Docker Image Features

- **🔒 Security**: Non-root user, minimal Alpine Linux base
- **📦 Optimized**: Multi-stage build, only production dependencies
- **🏥 Health Checks**: Built-in health monitoring
- **📊 Logging**: Structured logging with timestamps
- **⚡ Performance**: Optimized for production workloads
- **🔄 Signal Handling**: Graceful shutdown support

## 🔍 Monitoring & Debugging

### Health Check

The container includes a health check that runs every 30 seconds:

```bash
# Check container health status
docker ps

# View detailed health check logs
docker inspect mentoredge-backend-container | grep -A 10 "Health"
```

### Logs

```bash
# Follow logs in real-time
docker logs -f mentoredge-backend-container

# View last 50 lines
docker logs --tail 50 mentoredge-backend-container

# View logs with timestamps
docker logs -t mentoredge-backend-container
```

### Container Shell Access

```bash
# Access container shell for debugging
docker exec -it mentoredge-backend-container sh

# Check running processes
docker exec mentoredge-backend-container ps aux

# Check memory usage
docker exec mentoredge-backend-container free -h
```

## 🚀 Production Deployment

### Render Deployment

1. **Push to GitHub** with Docker files
2. **Create new Web Service** on Render
3. **Configure environment variables** in Render dashboard
4. **Set build and start commands:**
   - Build Command: `cd backend && npm install`
   - Start Command: `cd backend && npm start`

### AWS/GCP/Azure Container Services

1. **Build and tag image:**
   ```bash
   docker build -t mentoredge-backend:latest .
   docker tag mentoredge-backend:latest your-registry/mentoredge-backend:latest
   ```

2. **Push to container registry:**
   ```bash
   docker push your-registry/mentoredge-backend:latest
   ```

3. **Deploy using your cloud provider's container service**

## 🛠️ Troubleshooting

### Common Issues

1. **Port already in use:**
   ```bash
   # Find process using port 5000
   lsof -i :5000  # macOS/Linux
   netstat -ano | findstr :5000  # Windows
   
   # Kill the process or use different port
   docker run -p 3000:5000 mentoredge-backend
   ```

2. **Environment variables not loaded:**
   ```bash
   # Check if .env file exists and is readable
   ls -la .env
   
   # Verify environment variables in container
   docker exec mentoredge-backend-container env
   ```

3. **Health check failing:**
   ```bash
   # Check application logs
   docker logs mentoredge-backend-container
   
   # Test health endpoint manually
   curl http://localhost:5000/health
   ```

4. **Build failures:**
   ```bash
   # Clear Docker cache and rebuild
   docker system prune -a
   docker build --no-cache -t mentoredge-backend .
   ```

### Performance Tuning

1. **Memory limits:**
   ```bash
   # Run with memory limit
   docker run -m 512m mentoredge-backend
   ```

2. **CPU limits:**
   ```bash
   # Run with CPU limit
   docker run --cpus="1.0" mentoredge-backend
   ```

## 📚 Additional Resources

- [Docker Documentation](https://docs.docker.com/)
- [Docker Compose Documentation](https://docs.docker.com/compose/)
- [Node.js Docker Best Practices](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md)
- [Render Container Deployment](https://render.com/docs/deploy-an-image)
