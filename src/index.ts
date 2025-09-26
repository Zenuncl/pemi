#!/usr/bin/env node

import * as fs from 'fs';
import * as path from 'path';
import { ProvidentScraper } from './ProvidentScraper';
import { ApiServer, generateSampleApiKey } from './ApiServer';
import { ScraperConfig, ServerConfig } from './types';

interface CliArgs {
  mode: 'server' | 'file' | 'help' | 'generate-api-key';
  startDate?: string;
  endDate?: string;
  date?: string;
  port?: number;
  outputDir?: string;
  configFile?: string;
}

class UtilityScraperApp {
  private config: ScraperConfig;

  constructor() {
    this.config = this.loadConfig();
  }

  private loadConfig(): ScraperConfig {
    const configFile = process.env.CONFIG_FILE || './config.json';

    // Try to load from config file first
    if (fs.existsSync(configFile)) {
      try {
        const configData = JSON.parse(fs.readFileSync(configFile, 'utf8'));
        console.log(`📄 Configuration loaded from ${configFile}`);
        return {
          username: configData.username,
          password: configData.password,
          apiKeyPrefix: configData.apiKeyPrefix || 'PEMI',
          mode: 'file',
          outputDir: configData.outputDir || './output',
          serverConfig: {
            port: configData.server?.port || 3000,
            apiKeyPrefix: configData.server?.apiKeyPrefix || 'PEMI',
            corsOrigins: configData.server?.corsOrigins || ['*'],
            rateLimitWindowMs: configData.server?.rateLimitWindowMs || 60000,
            rateLimitMaxRequests: configData.server?.rateLimitMaxRequests || 10
          }
        };
      } catch (error) {
        console.warn(`⚠️  Failed to load config file ${configFile}: ${(error as Error).message}`);
      }
    }

    // Fall back to environment variables
    const username = process.env.PROVIDENT_USERNAME;
    const password = process.env.PROVIDENT_PASSWORD;

    if (!username || !password) {
      console.error('❌ Missing credentials!');
      console.error('Either create a config.json file or set environment variables:');
      console.error('  PROVIDENT_USERNAME=your_username');
      console.error('  PROVIDENT_PASSWORD=your_password');
      process.exit(1);
    }

    return {
      username,
      password,
      apiKeyPrefix: process.env.API_KEY_PREFIX || 'PEMI',
      mode: 'file',
      outputDir: process.env.OUTPUT_DIR || './output',
      serverConfig: {
        port: parseInt(process.env.PORT || '3000'),
        apiKeyPrefix: process.env.API_KEY_PREFIX || 'PEMI',
        corsOrigins: process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : ['*'],
        rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000'),
        rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '10')
      }
    };
  }

  private parseArgs(): CliArgs {
    const args = process.argv.slice(2);
    const parsed: CliArgs = {
      mode: 'help'
    };

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];

      switch (arg) {
        case '--mode':
          if (i + 1 < args.length) {
            const mode = args[++i] as 'server' | 'file';
            if (['server', 'file'].includes(mode)) {
              parsed.mode = mode;
            } else {
              console.error(`❌ Invalid mode: ${mode}. Use 'server' or 'file'`);
              process.exit(1);
            }
          }
          break;

        case '--date':
          if (i + 1 < args.length) {
            parsed.date = args[++i];
          }
          break;

        case '--start-date':
          if (i + 1 < args.length) {
            parsed.startDate = args[++i];
          }
          break;

        case '--end-date':
          if (i + 1 < args.length) {
            parsed.endDate = args[++i];
          }
          break;

        case '--port':
          if (i + 1 < args.length) {
            parsed.port = parseInt(args[++i]);
          }
          break;

        case '--output-dir':
          if (i + 1 < args.length) {
            parsed.outputDir = args[++i];
          }
          break;

        case '--config':
          if (i + 1 < args.length) {
            parsed.configFile = args[++i];
          }
          break;

        case '--help':
        case '-h':
          parsed.mode = 'help';
          break;

        case '--generate-api-key':
          parsed.mode = 'generate-api-key';
          break;

        default:
          if (arg.startsWith('--mode=')) {
            const mode = arg.split('=')[1] as 'server' | 'file';
            if (['server', 'file'].includes(mode)) {
              parsed.mode = mode;
            }
          } else if (arg.startsWith('--port=')) {
            const port = parseInt(arg.split('=')[1]);
            if (!isNaN(port)) {
              parsed.port = port;
            }
          } else if (arg.startsWith('--date=')) {
            parsed.date = arg.split('=')[1];
          } else if (arg.startsWith('--start-date=')) {
            parsed.startDate = arg.split('=')[1];
          } else if (arg.startsWith('--end-date=')) {
            parsed.endDate = arg.split('=')[1];
          } else if (arg.startsWith('--output-dir=')) {
            parsed.outputDir = arg.split('=')[1];
          } else if (arg.startsWith('--config=')) {
            parsed.configFile = arg.split('=')[1];
          } else if (!arg.startsWith('-')) {
            // Assume it's a date if it matches YYYY-MM-DD pattern
            if (/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
              if (!parsed.startDate && !parsed.date) {
                parsed.date = arg;
              } else if (parsed.startDate && !parsed.endDate) {
                parsed.endDate = arg;
              }
              parsed.mode = 'file'; // Default to file mode for date-only commands
            }
          }
          break;
      }
    }

    return parsed;
  }

  private showHelp(): void {
    console.log(`
🔧 Provident Utility Scraper v2.0.0

USAGE:
  npm start -- [OPTIONS]
  node dist/index.js [OPTIONS]

MODES:
  --mode=file         File output mode (default) - saves JSON files
  --mode=server       API server mode - runs HTTP API server

OPTIONS:
  --date=YYYY-MM-DD     Target date for scraping (file mode only)
  --start-date=YYYY-MM-DD  Start date for range scraping (file mode only)
  --end-date=YYYY-MM-DD    End date for range scraping (file mode only)
  --port=3000           Server port (server mode only, default: 3000)
  --output-dir=./output Output directory (default: ./output)
  --config=config.json  Config file path (default: ./config.json)
  --generate-api-key    Generate a sample API key
  --help, -h            Show this help message

ENVIRONMENT VARIABLES:
  PROVIDENT_USERNAME  Your Provident username
  PROVIDENT_PASSWORD  Your Provident password
  API_KEY_PREFIX      Prefix for API keys (default: PEMI)
  PORT               Server port (default: 3000)
  OUTPUT_DIR         Output directory (default: ./output)
  CORS_ORIGINS       Comma-separated allowed origins (default: *)
  RATE_LIMIT_WINDOW_MS    Rate limit window in ms (default: 60000)
  RATE_LIMIT_MAX_REQUESTS Rate limit max requests (default: 10)

EXAMPLES:
  # Scrape data for yesterday and save to file
  npm start

  # Scrape data for specific date
  npm start -- --mode=file --date=2024-01-15

  # Scrape data for date range
  npm start -- --mode=file --start-date=2024-01-01 --end-date=2024-01-31

  # Scrape data for date range using positional arguments
  npm start -- 2024-01-01 2024-01-31

  # Start API server
  npm start -- --mode=server --port=8080

  # Generate sample API key
  npm start -- --generate-api-key

CONFIG FILE (config.json):
  {
    "username": "your_username",
    "password": "your_password",
    "apiKeyPrefix": "PEMI",
    "outputDir": "./output",
    "server": {
      "port": 3000,
      "corsOrigins": ["*"],
      "rateLimitWindowMs": 60000,
      "rateLimitMaxRequests": 10
    }
  }

API USAGE (Server Mode):
  POST http://localhost:3000/api/scrape
  Content-Type: application/json

  {
    "date": "2024-01-15",
    "apiKey": "RANDOMSTRING+USERNAME+PASSWORD"
  }

INFLUXDB INTEGRATION:
  The JSON output is structured for easy import into InfluxDB:
  - Each utility type becomes a measurement
  - Readings contain tags (Name, Meter #) and fields (consumption, readings)
  - Timestamps are included for time-series data
`);
  }

  private generateApiKey(): void {
    const sampleKey = generateSampleApiKey(this.config.username, this.config.password);

    console.log('🔑 Sample API Key Generated:');
    console.log('');
    console.log(`${sampleKey}`);
    console.log('');
    console.log('Format breakdown:');
    console.log(`  Random Prefix: ${sampleKey.split('+')[0]}`);
    console.log(`  Username: ${this.config.username}`);
    console.log(`  Password: [HIDDEN]`);
    console.log('');
    console.log('💡 Use this key in API requests:');
    console.log('POST http://localhost:3000/api/scrape');
    console.log('Content-Type: application/json');
    console.log('');
    console.log(JSON.stringify({
      date: "2024-01-15",
      apiKey: sampleKey
    }, null, 2));
    console.log('');
    console.log('⚠️  Keep your API key secure and do not share it!');
  }

  private async runFileMode(args: CliArgs): Promise<void> {
    try {
      console.log('📁 Starting in FILE mode...');


      const scraper = new ProvidentScraper(this.config);

      // Determine dates
      let startDate = args.startDate || args.date;
      let endDate = args.endDate;

      const result = await scraper.run(startDate, endDate);

      console.log('\n🎉 File mode completed successfully!');
      console.log(`📂 Output files saved to: ${this.config.outputDir}`);
      console.log(`📊 Scraped ${Object.keys(result.readings).length} utility types`);

      // Display summary
      Object.entries(result.readings).forEach(([utility, readings]) => {
        console.log(`   ${utility}: ${readings.length} readings`);
      });

    } catch (error) {
      console.error('❌ File mode failed:', (error as Error).message);
      process.exit(1);
    }
  }

  private async runServerMode(): Promise<void> {
    try {
      console.log('🌐 Starting in SERVER mode...');

      if (!this.config.serverConfig) {
        throw new Error('Server configuration is missing');
      }

      const server = new ApiServer(this.config.serverConfig, this.config);
      await server.start();

      // Keep the process running
      process.on('SIGINT', () => {
        console.log('\n🛑 Shutting down server...');
        process.exit(0);
      });

      process.on('SIGTERM', () => {
        console.log('\n🛑 Shutting down server...');
        process.exit(0);
      });

    } catch (error) {
      console.error('❌ Server mode failed:', (error as Error).message);
      process.exit(1);
    }
  }

  public async run(): Promise<void> {
    const args = this.parseArgs();

    // Override config with CLI args if provided
    if (args.port && this.config.serverConfig) {
      this.config.serverConfig.port = args.port;
    }
    if (args.outputDir) {
      this.config.outputDir = args.outputDir;
    }

    switch (args.mode) {
      case 'help':
        this.showHelp();
        break;

      case 'generate-api-key':
        this.generateApiKey();
        break;

      case 'file':
        await this.runFileMode(args);
        break;

      case 'server':
        await this.runServerMode();
        break;

      default:
        console.error(`❌ Unknown mode: ${args.mode}`);
        this.showHelp();
        process.exit(1);
    }
  }
}

// Create sample config file if it doesn't exist
function createSampleConfig(): void {
  const configPath = './config.json';

  if (!fs.existsSync(configPath)) {
    const sampleConfig = {
      username: "YOUR_USERNAME_HERE",
      password: "YOUR_PASSWORD_HERE",
      apiKeyPrefix: "PEMI",
      outputDir: "./output",
      server: {
        port: 3000,
        corsOrigins: ["*"],
        rateLimitWindowMs: 60000,
        rateLimitMaxRequests: 10
      }
    };

    fs.writeFileSync(configPath, JSON.stringify(sampleConfig, null, 2));
    console.log(`📝 Created sample config file: ${configPath}`);
    console.log('   Please update with your credentials before running.');
  }
}

// Main execution
if (require.main === module) {
  createSampleConfig();

  const app = new UtilityScraperApp();
  app.run().catch(error => {
    console.error('💥 Application failed:', error);
    process.exit(1);
  });
}