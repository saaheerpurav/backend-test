@echo off
setlocal enabledelayedexpansion

REM MentorEDGE Backend Docker Management Script for Windows

REM Configuration
set IMAGE_NAME=mentoredge-backend
set CONTAINER_NAME=mentoredge-backend-container
set PORT=5000

REM Colors (limited in Windows batch)
set "INFO=[INFO]"
set "SUCCESS=[SUCCESS]"
set "WARNING=[WARNING]"
set "ERROR=[ERROR]"

if "%1"=="" goto :help
if "%1"=="help" goto :help
if "%1"=="build" goto :build
if "%1"=="run" goto :run
if "%1"=="stop" goto :stop
if "%1"=="remove" goto :remove
if "%1"=="restart" goto :restart
if "%1"=="logs" goto :logs
if "%1"=="shell" goto :shell
if "%1"=="health" goto :health
if "%1"=="deploy" goto :deploy
if "%1"=="clean" goto :clean
goto :help

:check_docker
echo %INFO% Checking if Docker is running...
docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo %ERROR% Docker is not running. Please start Docker Desktop and try again.
    exit /b 1
)
goto :eof

:build
call :check_docker
echo %INFO% Building Docker image: %IMAGE_NAME%
docker build -t %IMAGE_NAME% .
if %errorlevel% equ 0 (
    echo %SUCCESS% Docker image built successfully
) else (
    echo %ERROR% Failed to build Docker image
    exit /b 1
)
goto :eof

:run
call :check_docker
echo %INFO% Running container: %CONTAINER_NAME%

REM Stop and remove existing container if it exists
docker ps -a --format "table {{.Names}}" | findstr %CONTAINER_NAME% >nul 2>&1
if %errorlevel% equ 0 (
    echo %WARNING% Stopping and removing existing container
    docker stop %CONTAINER_NAME% >nul 2>&1
    docker rm %CONTAINER_NAME% >nul 2>&1
)

REM Check if .env file exists
if not exist .env (
    echo %WARNING% .env file not found. Using .env.template as reference.
    echo %WARNING% Please create .env file with your actual environment variables.
    goto :eof
)

REM Run the container
docker run -d --name %CONTAINER_NAME% -p %PORT%:%PORT% --env-file .env --restart unless-stopped %IMAGE_NAME%
if %errorlevel% equ 0 (
    echo %SUCCESS% Container started successfully on port %PORT%
    echo %INFO% Container logs: docker logs %CONTAINER_NAME%
    echo %INFO% Health check: curl http://localhost:%PORT%/health
) else (
    echo %ERROR% Failed to start container
    exit /b 1
)
goto :eof

:stop
call :check_docker
echo %INFO% Stopping container: %CONTAINER_NAME%
docker stop %CONTAINER_NAME%
if %errorlevel% equ 0 (
    echo %SUCCESS% Container stopped
) else (
    echo %ERROR% Failed to stop container
)
goto :eof

:remove
call :check_docker
echo %INFO% Removing container: %CONTAINER_NAME%
docker rm %CONTAINER_NAME%
if %errorlevel% equ 0 (
    echo %SUCCESS% Container removed
) else (
    echo %ERROR% Failed to remove container
)
goto :eof

:restart
call :check_docker
echo %INFO% Restarting container...
call :stop
call :remove
call :run
goto :eof

:logs
call :check_docker
echo %INFO% Showing logs for container: %CONTAINER_NAME%
docker logs -f %CONTAINER_NAME%
goto :eof

:shell
call :check_docker
echo %INFO% Entering container shell: %CONTAINER_NAME%
docker exec -it %CONTAINER_NAME% sh
goto :eof

:health
call :check_docker
echo %INFO% Checking container health...
docker ps --format "table {{.Names}}\t{{.Status}}" | findstr %CONTAINER_NAME% >nul 2>&1
if %errorlevel% equ 0 (
    echo %SUCCESS% Container is running
    echo %INFO% Testing health endpoint...
    curl -f http://localhost:%PORT%/health >nul 2>&1
    if !errorlevel! equ 0 (
        echo %SUCCESS% Health check passed
    ) else (
        echo %ERROR% Health check failed
    )
) else (
    echo %ERROR% Container is not running
)
goto :eof

:deploy
call :check_docker
call :build
call :run
goto :eof

:clean
call :check_docker
echo %INFO% Cleaning up...
docker stop %CONTAINER_NAME% >nul 2>&1
docker rm %CONTAINER_NAME% >nul 2>&1
docker rmi %IMAGE_NAME% >nul 2>&1
echo %SUCCESS% Cleanup completed
goto :eof

:help
echo MentorEDGE Backend Docker Management
echo.
echo Usage: %0 [COMMAND]
echo.
echo Commands:
echo   build     Build the Docker image
echo   run       Run the container
echo   stop      Stop the container
echo   remove    Remove the container
echo   restart   Restart the container (stop + remove + run)
echo   logs      Show container logs
echo   shell     Enter container shell
echo   health    Check container health
echo   deploy    Build and run (full deployment)
echo   clean     Stop and remove container, remove image
echo   help      Show this help message
goto :eof
