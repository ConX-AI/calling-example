#!/usr/bin/env ruby
# Simple server runner that works on Windows
require "bundler/setup"
require "rack"
require "dotenv/load"

# Load the app
require_relative "./app"

# Start Puma server (better Windows support for WebSockets)
require "puma"
require "puma/server"

puts "Starting server on http://0.0.0.0:9292"

# Configure Puma
server = Puma::Server.new(App)
server.add_tcp_listener("0.0.0.0", 9292)
server.run.join

