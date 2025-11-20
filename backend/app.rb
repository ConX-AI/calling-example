require "sinatra/base"
require "json"
require "vonage"
require "faye/websocket"
require "securerandom"
require "rack/utils"
require "thread"

class App < Sinatra::Base
  FRONTEND_ORIGIN = "http://localhost:5173"

  configure do
    # Relax Rack::Protection for external Vonage webhooks.
    # In production, configure an allowlist.
    set :environment, :production
    disable :protection

    enable :logging

    # Debug env loading (mask sensitive values)
    puts "[ENV] VONAGE_APPLICATION_ID=#{ENV['VONAGE_APPLICATION_ID']&.slice(0, 8)}..."
    puts "[ENV] VONAGE_API_KEY=#{ENV['VONAGE_API_KEY']&.slice(0, 4)}..."
    puts "[ENV] VONAGE_NUMBER=#{ENV['VONAGE_NUMBER']}"
    puts "[ENV] BASE_URL=#{ENV['BASE_URL']}"
  end

  helpers do
    def cors_headers
      {
        "Access-Control-Allow-Origin" => FRONTEND_ORIGIN,
        "Access-Control-Allow-Methods" => "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
        "Access-Control-Allow-Headers" => "Origin, X-Requested-With, Content-Type, Accept, Authorization",
        "Access-Control-Allow-Credentials" => "false",
        "Access-Control-Max-Age" => "86400",
        "Access-Control-Expose-Headers" => "location,link"
      }
    end
  end

  before do
    headers cors_headers
  end

  # Simple CORS preflight handler for /vonage/call
  options "/vonage/call" do
    headers cors_headers
    halt 204
  end

  # Stores active WebSocket connections: call_id => { role => ws }
  def self.connections
    @connections ||= {}
  end

  # Maps internal call_id to Vonage UUID
  def self.call_sessions
    @call_sessions ||= {}
  end

  # Maps Vonage UUID to internal call_id
  def self.reverse_sessions
    @reverse_sessions ||= {}
  end

  def self.mutex
    @mutex ||= Mutex.new
  end

  helpers do
    def json(body, status: 200)
      content_type :json
      halt status, JSON.dump(body)
    end

    def vonage_client
      @vonage_client ||= begin
        application_id = ENV["VONAGE_APPLICATION_ID"]
        key_path = ENV["VONAGE_PRIVATE_KEY_PATH"]
        env_key  = ENV["VONAGE_PRIVATE_KEY"]

        unless application_id
          raise "VONAGE_APPLICATION_ID must be set for Voice API"
        end

        private_key =
          if key_path
            expanded_path = File.expand_path(key_path)
            if File.exist?(expanded_path)
              File.read(expanded_path)
            else
              nil
            end
          else
            env_key
          end

        unless private_key
          raise "Either VONAGE_PRIVATE_KEY_PATH or VONAGE_PRIVATE_KEY must be set for Voice API"
        end

        private_key = private_key.include?("\\n") ? private_key.gsub("\\n", "\n") : private_key
        private_key = private_key.strip

        opts = {
          application_id: application_id,
          private_key: private_key
        }

        api_key = ENV["VONAGE_API_KEY"]
        api_secret = ENV["VONAGE_API_SECRET"]
        if api_key && api_secret
          opts[:api_key] = api_key
          opts[:api_secret] = api_secret
        end

        Vonage::Client.new(opts)
      end
    end
  end

  # Start an outbound call
  post "/vonage/call" do
    payload = JSON.parse(request.body.read) rescue {}
    to = payload["to"]

    json({ error: "Missing 'to' phone number" }, status: 400) unless to.is_a?(String) && !to.empty?

    vonage_number = ENV["VONAGE_NUMBER"]
    json({ error: "VONAGE_NUMBER not configured" }, status: 500) unless vonage_number

    base_url = ENV["BASE_URL"]
    json({ error: "BASE_URL not configured" }, status: 500) unless base_url

    call_id = SecureRandom.uuid

    begin
      response = vonage_client.voice.create(
        to: [{ type: "phone", number: to }],
        from: { type: "phone", number: vonage_number },
        answer_url: ["#{base_url}/vonage/answer?callId=#{call_id}"],
        event_url: ["#{base_url}/vonage/event"],
      )

      uuid = begin
        if response.respond_to?(:uuid)
          response.uuid
        elsif response.respond_to?(:calls) && response.calls.is_a?(Array)
          response.calls.first&.uuid
        end
      rescue
        nil
      end

      if uuid
        App.mutex.synchronize do
          App.call_sessions[call_id] = uuid
          App.reverse_sessions[uuid] = call_id
        end
      end

      json({ uuid: uuid, callId: call_id })
    rescue => e
      warn "Failed to create outbound call: #{e.class}: #{e.message}"
      json({ error: "Failed to create outbound call" }, status: 500)
    end
  end

  # Hang up a call by UUID
  post "/vonage/hangup" do
    payload = JSON.parse(request.body.read) rescue {}
    uuid = payload["uuid"]

    json({ error: "Missing call uuid" }, status: 400) unless uuid

    begin
      vonage_client.voice.update(uuid, action: "hangup")
      json({ success: true })
    rescue => e
      logger.error "Failed to hang up call: #{e.class}: #{e.message}"
      json({ error: "Failed to hang up call" }, status: 500)
    end
  end

  # Answer webhook: return NCCO that connects a WebSocket audio leg
  get "/vonage/answer" do
    call_id = params["callId"] || SecureRandom.uuid

    ws_base = ENV["AUDIO_WS_URL"] || (ENV["BASE_URL"]&.sub(/^http/, "ws")) || "ws://localhost:9292"
    ws_uri = "#{ws_base}/call-audio?role=vonage&callId=#{call_id}"

    ncco = [
      {
        action: "connect",
        endpoint: [
          {
            type: "websocket",
            uri: ws_uri,
            "content-type": "audio/l16;rate=16000"
          }
        ]
      }
    ]

    content_type :json
    JSON.dump(ncco)
  end

  # Event webhook
  post "/vonage/event" do
    body = request.body.read
    data = JSON.parse(body) rescue {}
    
    status_type = data["status"]
    uuid = data["uuid"]

    # Forward status updates to the frontend if connected
    if uuid
      call_id = App.reverse_sessions[uuid]
      if call_id
        ws = nil
        App.mutex.synchronize do
          if App.connections[call_id]
            ws = App.connections[call_id]["browser"]
          end
        end

        if ws
          # Send status update to frontend
          begin
            ws.send(JSON.dump({ type: "status", status: status_type }))
          rescue => e
            warn "Failed to send status update: #{e.message}"
          end
        end
      end
    end

    status 200
  end

  get "/vonage/event" do
    status 200
  end

  # Default root
  get "/" do
    "Voice Call Ruby backend is running"
  end

  # Test endpoint
  get "/test" do
    json({ status: "ok", message: "Backend is running" })
  end

  # WebSocket bridge
  def self.call(env)
    if Faye::WebSocket.websocket?(env) && env["PATH_INFO"] == "/call-audio"
      begin
        ws = Faye::WebSocket.new(env, nil, ping: 25)

        query = Rack::Utils.parse_query(env["QUERY_STRING"].to_s)
        call_id = query["callId"] || SecureRandom.uuid
        role = query["role"] || "browser"

        mutex.synchronize do
          connections[call_id] ||= {}
          connections[call_id][role] = ws
        end

        ws.on :open do |_event|
          if role == "browser"
             ws.send(JSON.dump({ type: "connected", callId: call_id }))
          end
        end
      rescue => e
        warn "[WS] Error creating WebSocket: #{e.class}: #{e.message}"
        return [500, {"Content-Type" => "text/plain"}, ["WebSocket creation failed"]]
      end

      ws.on :message do |event|
        begin
          other_role = role == "browser" ? "vonage" : "browser"
          other = nil

          mutex.synchronize do
            other = connections.dig(call_id, other_role)
          end

          next unless other

          if role == "browser"
            # Browser → Vonage: JSON payload with PCM int16 samples
            data = JSON.parse(event.data) rescue nil
            if data && data["type"] == "audio" && data["data"].is_a?(Array)
              other.send(data["data"])
            end
          else
            # Vonage → Browser: Forward binary audio data
            if event.data.is_a?(Array)
               other.send(event.data)
            elsif event.data.is_a?(String)
               # It could be a JSON control message OR binary audio delivered as a String.
               # Try to parse as JSON first.
               is_json = false
               begin
                 if event.data.strip.start_with?("{")
                   msg = JSON.parse(event.data)
                   is_json = true
                   # Handle control message if needed, otherwise ignore
                 end
               rescue JSON::ParserError
                 # Not JSON, assume binary audio
               end

               unless is_json
                 # Forward as audio
                 # Ensure we send it as binary (Array of bytes or raw string if driver supports)
                 # Faye usually handles String as Text frame, so we might need to unpack it
                 # if we want to force Binary frame, OR just send it and hope the frontend
                 # treats it as binary if the WebSocket OpCode is correct.
                 # But safe bet: unpack to bytes if it's not JSON.
                 other.send(event.data.unpack("C*"))
               end
            end
          end
        rescue => e
          # Swallow errors to avoid crashing the WS loop
        end
      end

      ws.on :close do |event|
        mutex.synchronize do
          if connections[call_id]
            connections[call_id].delete(role)
            connections.delete(call_id) if connections[call_id].empty?
          end
        end

        # If browser hangs up (disconnects), terminate the call
        if role == "browser"
          uuid = call_sessions[call_id]
          if uuid
            begin
              # We need a new client instance here as we are in class method scope
              # or we can access the helper method if we move logic.
              # Simplified: create a new client for hangup.
              application_id = ENV["VONAGE_APPLICATION_ID"]
              private_key = ENV["VONAGE_PRIVATE_KEY"]
              if application_id && private_key
                private_key = private_key.include?("\\n") ? private_key.gsub("\\n", "\n") : private_key
                client = Vonage::Client.new(application_id: application_id, private_key: private_key)
                client.voice.update(uuid, action: "hangup")
              end
            rescue => e
               # Call might already be ended
            end
          end
        end

        ws = nil
      end

      return ws.rack_response
    end

    super(env)
  end
end
