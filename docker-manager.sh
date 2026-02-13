#!/bin/bash

# MentorEDGE Backend Docker Management Script

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
IMAGE_NAME="mentoredge-backend"
CONTAINER_NAME="mentoredge-backend-container"
PORT="5000"

# Function to print colored output
print_status() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to check if Docker is running
check_docker() {
    if ! docker info >/dev/null 2>&1; then
        print_error "Docker is not running. Please start Docker and try again."
        exit 1
    fi
}

# Function to build the Docker image
build_image() {
    print_status "Building Docker image: $IMAGE_NAME"
    docker build -t $IMAGE_NAME .
    print_success "Docker image built successfully"
}

# Function to run the container
run_container() {
    print_status "Running container: $CONTAINER_NAME"
    
    # Stop and remove existing container if it exists
    if docker ps -a --format 'table {{.Names}}' | grep -q $CONTAINER_NAME; then
        print_warning "Stopping and removing existing container"
        docker stop $CONTAINER_NAME >/dev/null 2>&1 || true
        docker rm $CONTAINER_NAME >/dev/null 2>&1 || true
    fi
    
    # Check if .env file exists
    if [ ! -f .env ]; then
        print_warning ".env file not found. Using .env.template as reference."
        print_warning "Please create .env file with your actual environment variables."
        return 1
    fi
    
    # Run the container
    docker run -d \
        --name $CONTAINER_NAME \
        -p $PORT:$PORT \
        --env-file .env \
        --restart unless-stopped \
        $IMAGE_NAME
    
    print_success "Container started successfully on port $PORT"
    print_status "Container logs: docker logs $CONTAINER_NAME"
    print_status "Health check: curl http://localhost:$PORT/health"
}

# Function to stop the container
stop_container() {
    print_status "Stopping container: $CONTAINER_NAME"
    docker stop $CONTAINER_NAME
    print_success "Container stopped"
}

# Function to remove the container
remove_container() {
    print_status "Removing container: $CONTAINER_NAME"
    docker rm $CONTAINER_NAME
    print_success "Container removed"
}

# Function to show logs
show_logs() {
    print_status "Showing logs for container: $CONTAINER_NAME"
    docker logs -f $CONTAINER_NAME
}

# Function to enter container shell
enter_shell() {
    print_status "Entering container shell: $CONTAINER_NAME"
    docker exec -it $CONTAINER_NAME sh
}

# Function to check container health
health_check() {
    print_status "Checking container health..."
    if docker ps --format 'table {{.Names}}\t{{.Status}}' | grep -q $CONTAINER_NAME; then
        print_success "Container is running"
        
        # Check health endpoint
        if command -v curl >/dev/null 2>&1; then
            print_status "Testing health endpoint..."
            if curl -f http://localhost:$PORT/health >/dev/null 2>&1; then
                print_success "Health check passed"
            else
                print_error "Health check failed"
            fi
        else
            print_warning "curl not available, skipping health endpoint test"
        fi
    else
        print_error "Container is not running"
    fi
}

# Function to show help
show_help() {
    echo "MentorEDGE Backend Docker Management"
    echo ""
    echo "Usage: $0 [COMMAND]"
    echo ""
    echo "Commands:"
    echo "  build     Build the Docker image"
    echo "  run       Run the container"
    echo "  stop      Stop the container"
    echo "  remove    Remove the container"
    echo "  restart   Restart the container (stop + remove + run)"
    echo "  logs      Show container logs"
    echo "  shell     Enter container shell"
    echo "  health    Check container health"
    echo "  deploy    Build and run (full deployment)"
    echo "  clean     Stop and remove container, remove image"
    echo "  help      Show this help message"
}

# Main script logic
case "${1:-help}" in
    build)
        check_docker
        build_image
        ;;
    run)
        check_docker
        run_container
        ;;
    stop)
        check_docker
        stop_container
        ;;
    remove)
        check_docker
        remove_container
        ;;
    restart)
        check_docker
        stop_container || true
        remove_container || true
        run_container
        ;;
    logs)
        check_docker
        show_logs
        ;;
    shell)
        check_docker
        enter_shell
        ;;
    health)
        check_docker
        health_check
        ;;
    deploy)
        check_docker
        build_image
        run_container
        ;;
    clean)
        check_docker
        stop_container || true
        remove_container || true
        docker rmi $IMAGE_NAME || true
        print_success "Cleanup completed"
        ;;
    help|*)
        show_help
        ;;
esac
