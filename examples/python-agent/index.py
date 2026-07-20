import sys
import os

# Append the SDK path dynamically so it runs locally without installation
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "../../packages/sdk-python")))

from web_agent_proxy import WebAgentProxyClient

def main():
    print("=== Web Agent Proxy Python SDK Example ===")
    
    # Initialize the client
    client = WebAgentProxyClient(bridge_url="http://localhost:8080")
    
    try:
        # 1. Fetch connected browsers
        print("[Agent] Fetching active browsers from bridge...")
        browsers = client.get_browsers()
        
        if not browsers:
            print("[Agent] ❌ Error: No browser clients registered. Start the simulator first!")
            return
            
        print(f"[Agent] Found {len(browsers)} browser(s):")
        for b in browsers:
            print(f"  - ID: {b['id']} | Name: {b['metadata']['name']} | Status: {b['status']}")

        # 2. Perform scraping request
        target_url = "https://api.ipify.org?format=json"
        print(f"\n[Agent] Routing scrape request to [{browsers[0]['id']}] for URL: {target_url}")
        
        # Scrape and print the result
        content = client.scrape(target_url, client_id=browsers[0]['id'])
        print("[Agent] Success! Response:")
        print(content)
        
    except Exception as e:
        print(f"[Agent] ❌ Error: {e}")

if __name__ == "__main__":
    main()
