#!/usr/bin/env ruby
require "bundler/setup"
require "dotenv/load"
require "vonage"
require "vonage/jwt"

puts "=" * 60
puts "Vonage Credentials Test"
puts "=" * 60

# Load credentials
app_id = ENV["VONAGE_APPLICATION_ID"]
key_path = ENV["VONAGE_PRIVATE_KEY_PATH"]
api_key = ENV["VONAGE_API_KEY"]
api_secret = ENV["VONAGE_API_SECRET"]

puts "\n1. Checking environment variables:"
puts "   VONAGE_APPLICATION_ID: #{app_id ? "✓ #{app_id[0..8]}..." : "✗ NOT SET"}"
puts "   VONAGE_PRIVATE_KEY_PATH: #{key_path ? "✓ #{key_path}" : "✗ NOT SET"}"
puts "   VONAGE_API_KEY: #{api_key ? "✓ #{api_key[0..4]}..." : "✗ NOT SET"}"
puts "   VONAGE_API_SECRET: #{api_secret ? "✓ Present" : "✗ NOT SET"}"

if key_path
  expanded_path = File.expand_path(key_path)
  if File.exist?(expanded_path)
    private_key = File.read(expanded_path).strip
    puts "\n2. Private key file:"
    puts "   Path: #{expanded_path}"
    puts "   Size: #{private_key.length} bytes"
    puts "   Valid PEM: #{private_key.include?("-----BEGIN PRIVATE KEY-----") && private_key.include?("-----END PRIVATE KEY-----")}"
  else
    puts "\n2. ✗ Private key file not found at: #{expanded_path}"
    exit 1
  end
else
  puts "\n2. ✗ VONAGE_PRIVATE_KEY_PATH not set"
  exit 1
end

puts "\n3. Testing JWT generation:"
begin
  jwt = Vonage::JWT.generate(
    application_id: app_id,
    private_key: private_key,
    ttl: 60
  )
  puts "   ✓ JWT generated successfully (#{jwt.length} chars)"
rescue => e
  puts "   ✗ JWT generation failed: #{e.class}: #{e.message}"
  exit 1
end

puts "\n4. Testing Vonage client creation:"
begin
  client = Vonage::Client.new(
    application_id: app_id,
    private_key: private_key
  )
  puts "   ✓ Client created"
rescue => e
  puts "   ✗ Client creation failed: #{e.class}: #{e.message}"
  exit 1
end

puts "\n5. Testing a simple Voice API call (list applications):"
begin
  # Try to list applications to verify the credentials work with Vonage API
  apps = client.applications.list
  puts "   ✓ API call successful"
  puts "   Found #{apps._embedded.applications.count} applications"
  
  # Check if our app_id is in the list
  our_app = apps._embedded.applications.find { |a| a.id == app_id }
  if our_app
    puts "\n6. ✓ Found your application:"
    puts "   Name: #{our_app.name}"
    puts "   ID: #{our_app.id}"
    puts "   Capabilities: #{our_app.capabilities&.keys&.join(', ') || 'None'}"
    
    if our_app.capabilities&.key?('voice')
      puts "   ✓ Voice capability is enabled"
    else
      puts "   ✗ Voice capability is NOT enabled for this application"
      puts "   This is why Voice API calls are failing!"
    end
  else
    puts "\n6. ✗ Your APPLICATION_ID (#{app_id}) not found in the account"
    puts "   This means the Application ID and API credentials don't match"
  end
rescue => e
  puts "   ✗ API call failed: #{e.class}: #{e.message}"
  
  if e.respond_to?(:http_response) && e.http_response
    puts "   HTTP Code: #{e.http_response.code}"
    puts "   Response: #{e.http_response.body}"
  end
end

puts "\n" + "=" * 60

