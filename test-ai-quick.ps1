# Quick AI Features Test Script for PowerShell
# Tests the AI endpoints quickly

param(
    [string]$Token = $env:AUTH_TOKEN,
    [string]$BackendUrl = "http://localhost:5000"
)

if (-not $Token) {
    Write-Host "❌ Error: AUTH_TOKEN not set" -ForegroundColor Red
    Write-Host "💡 Set it with: `$env:AUTH_TOKEN='your_jwt_token'" -ForegroundColor Yellow
    Write-Host "   Or pass it: .\test-ai-quick.ps1 -Token 'your_token'" -ForegroundColor Yellow
    exit 1
}

Write-Host "`n🔍 Testing AI Features..." -ForegroundColor Cyan
Write-Host "Backend URL: $BackendUrl`n" -ForegroundColor Gray

# Headers
$headers = @{
    "Authorization" = "Bearer $Token"
    "Content-Type" = "application/json"
}

# Test 1: Create Chat Session
Write-Host "1️⃣ Creating chat session..." -ForegroundColor Yellow
try {
    $body = @{ title = "PowerShell Test Chat" } | ConvertTo-Json
    $response = Invoke-RestMethod -Uri "$BackendUrl/api/ai/chat/sessions" -Method POST -Headers $headers -Body $body
    $sessionId = $response.data.id
    Write-Host "   ✅ Session created: $sessionId" -ForegroundColor Green
    
    # Test 2: Send Message
    Write-Host "`n2️⃣ Sending test message..." -ForegroundColor Yellow
    $messageBody = @{ message = "Say hello to MentorEDGE!" } | ConvertTo-Json
    $msgResponse = Invoke-RestMethod -Uri "$BackendUrl/api/ai/chat/sessions/$sessionId/messages" -Method POST -Headers $headers -Body $messageBody
    Write-Host "   ✅ Message sent!" -ForegroundColor Green
    Write-Host "   Response: $($msgResponse.data.assistantMessage.content.Substring(0, [Math]::Min(100, $msgResponse.data.assistantMessage.content.Length)))..." -ForegroundColor Gray
    Write-Host "   Tokens used: $($msgResponse.data.tokensUsed)" -ForegroundColor Gray
    
    # Test 3: Validate Research Topic
    Write-Host "`n3️⃣ Testing topic validation..." -ForegroundColor Yellow
    $topicBody = @{ topic = "Machine learning in healthcare" } | ConvertTo-Json
    $topicResponse = Invoke-RestMethod -Uri "$BackendUrl/api/ai/research/validate-topic" -Method POST -Headers $headers -Body $topicBody
    Write-Host "   ✅ Topic validated!" -ForegroundColor Green
    Write-Host "   Analysis length: $($topicResponse.data.analysis.Length) characters" -ForegroundColor Gray
    Write-Host "   Tokens used: $($topicResponse.data.tokensUsed)" -ForegroundColor Gray
    
    # Cleanup: Delete session
    Write-Host "`n🧹 Cleaning up test session..." -ForegroundColor Yellow
    Invoke-RestMethod -Uri "$BackendUrl/api/ai/chat/sessions/$sessionId" -Method DELETE -Headers $headers | Out-Null
    Write-Host "   ✅ Session deleted`n" -ForegroundColor Green
    
    Write-Host "🎉 All AI features are working correctly!`n" -ForegroundColor Green
    
} catch {
    Write-Host "   ❌ Error: $($_.Exception.Message)" -ForegroundColor Red
    if ($_.ErrorDetails.Message) {
        Write-Host "   Details: $($_.ErrorDetails.Message)" -ForegroundColor Red
    }
    exit 1
}

