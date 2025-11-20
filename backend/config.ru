require "bundler/setup"
require "dotenv/load"
require_relative "./app"

# Properly handle WebSocket connections with Faye
use Rack::CommonLogger
run App





