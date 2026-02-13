/**
 * Health Check Script for Docker Container
 * This script is used by Docker's HEALTHCHECK instruction
 */

const http = require('http');

const options = {
  host: 'localhost',
  port: process.env.PORT || 5000,
  path: '/health',
  timeout: 5000,
  method: 'GET',
};

const request = http.request(options, (res) => {
  console.log(`Health check response: ${res.statusCode}`);

  if (res.statusCode === 200) {
    let body = '';
    res.on('data', (chunk) => {
      body += chunk;
    });

    res.on('end', () => {
      try {
        const healthData = JSON.parse(body);
        if (healthData.status === 'OK') {
          console.log('✅ Health check passed');
          process.exit(0);
        } else {
          console.log('❌ Health check failed: Invalid status');
          process.exit(1);
        }
      } catch {
        console.log('❌ Health check failed: Invalid JSON response');
        process.exit(1);
      }
    });
  } else {
    console.log(`❌ Health check failed: HTTP ${res.statusCode}`);
    process.exit(1);
  }
});

request.on('error', (err) => {
  console.log(`❌ Health check error: ${err.message}`);
  process.exit(1);
});

request.on('timeout', () => {
  console.log('❌ Health check timeout');
  request.destroy();
  process.exit(1);
});

request.end();
