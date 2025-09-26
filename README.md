# Provident Utility Scraper

A TypeScript-based utility scraper for extracting meter readings from the Provident MeterConnex portal at https://provident.meterconnex.com.

## ⚠️ **IMPORTANT WARNING** ⚠️

**This is NOT an official tool from Provident or MeterConnex. This is an unofficial third-party scraper that automates web browser interactions.**

**USE AT YOUR OWN RISK:**
- This tool may break if the website changes
- Your account could be suspended for automated access
- No warranty or support is provided
- Use responsibly and respect the website's terms of service
- Consider rate limiting to avoid overwhelming their servers

**The authors and contributors are not responsible for any consequences from using this tool.**

## Features

- 🔄 **Dual Mode Operation**: File output mode and API server mode
- 🌐 **Modern API Integration**: Uses internal MeterConnex APIs for reliable data extraction
- 🔐 **Secure Authentication**: Session management with cookie persistence
- 📊 **Multi-Utility Support**: Cold Water, Hot Water, and Electricity readings
- 🗓️ **Flexible Date Ranges**: Single day or date range scraping
- 📁 **Structured Output**: JSON format optimized for InfluxDB integration
- 🚀 **RESTful API**: Built-in HTTP server for remote access
- 🛡️ **Rate Limiting**: Built-in protection against excessive requests

## Installation

### Prerequisites
- Node.js (version 14 or higher)
- npm or yarn
- Valid Provident MeterConnex account credentials

### Setup
```bash
# Clone the repository
git clone <repository-url>
cd provident-utility-scraper

# Install dependencies
npm install

# Build the project
npm run build
```

## Configuration

### Method 1: Configuration File (Recommended)
Create a `config.json` file in the project root:

```json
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
```

### Method 2: Environment Variables
```bash
export PROVIDENT_USERNAME="your_username"
export PROVIDENT_PASSWORD="your_password"
export API_KEY_PREFIX="PEMI"
export OUTPUT_DIR="./output"
export PORT="3000"
export CORS_ORIGINS="*"
export RATE_LIMIT_WINDOW_MS="60000"
export RATE_LIMIT_MAX_REQUESTS="10"
```

## Usage

### File Mode (Default)

**Scrape yesterday's data:**
```bash
npm start
```

**Scrape specific date:**
```bash
npm start -- --mode=file --date=2024-01-15
```

**Scrape date range:**
```bash
npm start -- --mode=file --start-date=2024-01-01 --end-date=2024-01-31
```

**Using positional arguments:**
```bash
npm start -- 2024-01-01 2024-01-31
```

### Server Mode

**Start API server:**
```bash
npm start -- --mode=server --port=8080
```

**Server endpoints:**
- `GET /health` - Health check
- `GET /api/docs` - API documentation
- `POST /api/scrape` - Scrape utility data

**Example API request:**
```bash
curl -X POST http://localhost:3000/api/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "date": "2024-01-15",
    "apiKey": "RANDOMSTRING+username+password"
  }'
```

### API Key Generation

Generate a sample API key:
```bash
npm start -- --generate-api-key
```

## Command Line Options

```
USAGE:
  npm start -- [OPTIONS]

MODES:
  --mode=file         File output mode (default)
  --mode=server       API server mode

OPTIONS:
  --date=YYYY-MM-DD     Target date for scraping
  --start-date=YYYY-MM-DD  Start date for range scraping
  --end-date=YYYY-MM-DD    End date for range scraping
  --port=3000           Server port (default: 3000)
  --output-dir=./output Output directory (default: ./output)
  --config=config.json  Config file path (default: ./config.json)
  --generate-api-key    Generate a sample API key
  --help, -h            Show help message
```

## Output Format

### File Output
Data is saved as JSON files in the output directory:
- `utility-readings-YYYY-MM-DD.json` - Main readings data
- `utility-scrape-summary.json` - Execution summary
- `cookies.json` - Session cookies (for reuse)

### Example Output Structure
```json
{
  "success": true,
  "scrapeTime": "2024-01-15T10:30:00.000Z",
  "startDate": "2024-01-15",
  "endDate": "2024-01-15",
  "apiUsed": true,
  "readings": {
    "cold_water": [
      {
        "Name": "Unit 101 - Cold Water",
        "Meter #": "MP:12345",
        "Start Read": 1250.5,
        "End Read": 1252.3,
        "Consumption": 1.8,
        "Daily Avg": 1.8,
        "Unit": "m3",
        "UtilityType": "Cold Water",
        "StartDate": "2024-01-15",
        "EndDate": "2024-01-15"
      }
    ],
    "hot_water": [...],
    "electricity": [...]
  }
}
```

## API Key Format

API keys use the format: `RANDOMSTRING+USERNAME+PASSWORD`

Example: `a1b2c3d4e5f6+johndoe+mypassword123`

- **RANDOMSTRING**: Random prefix (generated automatically)
- **USERNAME**: Your Provident username
- **PASSWORD**: Your Provident password

## 🌐 API Endpoints

### `POST /api/scrape`

Scrape utility data for a specific date.

**Request:**
```json
{
  "date": "2024-01-15",
  "apiKey": "RANDOMSTRING+USERNAME+PASSWORD"
}
```

**Response:**
```json
{
  "success": true,
  "timestamp": "2024-01-15T12:00:00.000Z",
  "data": {
    "success": true,
    "scrapeTime": "2024-01-15T12:00:00.000Z",
    "targetDate": "2024-01-15",
    "readings": {
      "Cold Water": [...],
      "Hot Water": [...],
      "Electricity": [...]
    }
  }
}
```

### `GET /health`

Health check endpoint.

**Response:**
```json
{
  "success": true,
  "timestamp": "2024-01-15T12:00:00.000Z",
  "status": "healthy",
  "version": "2.0.0"
}
```

### `GET /api/docs`

API documentation endpoint.

## 📊 Output Format

The scraper outputs JSON data in the following format:

```json
{
  "success": true,
  "scrapeTime": "2024-01-15T12:00:00.000Z",
  "targetDate": "2024-01-15",
  "readings": {
    "Cold Water": [
      {
        "Name": "Unit 101",
        "Meter #": "123456",
        "Start Read": 1000,
        "End Read": 1025,
        "Consumption": 25,
        "Daily Avg": 2.5,
        "Date": "2024-01-15"
      }
    ],
    "Hot Water": [...],
    "Electricity": [...]
  }
}
```

## 🗄️ InfluxDB Integration

The output is structured for easy import into InfluxDB:

```bash
# Example InfluxDB Line Protocol conversion
# Measurement: cold_water
# Tags: name=Unit101, meter=123456
# Fields: consumption=25, daily_avg=2.5
# Time: 2024-01-15T00:00:00Z

cold_water,name=Unit101,meter=123456 consumption=25,daily_avg=2.5 1705276800000000000
```

## 🛠️ Development

```bash
# Development mode with auto-reload
npm run dev

# Build TypeScript
npm run build

# Run linting
npm run lint

# Run tests
npm test
```

## 📁 Project Structure

```
├── src/
│   ├── types.ts           # TypeScript interfaces and types
│   ├── ProvidentScraper.ts # Main scraper class
│   ├── ApiServer.ts       # Express API server
│   └── index.ts           # CLI entry point
├── dist/                  # Compiled JavaScript output
├── output/               # Default output directory
├── config.json           # Configuration file
├── tsconfig.json         # TypeScript configuration
├── package.json          # Node.js dependencies
└── README.md            # This file
```

## 🔒 Security Features

- **API Key Authentication**: Secure authentication with username/password validation
- **Rate Limiting**: Prevents API abuse with configurable limits
- **CORS Protection**: Configurable CORS origins
- **Request Validation**: Comprehensive input validation
- **Error Handling**: Secure error responses without sensitive information

## 🚨 Error Handling

The scraper includes comprehensive error handling:

- **Login Failures**: Automatic retry and session management
- **Network Issues**: Retry logic and timeout handling
- **Data Parsing**: Graceful handling of unexpected HTML structure
- **API Errors**: Detailed error responses for troubleshooting

## 📝 Logging

All operations are logged with timestamps:

- ✅ Success operations
- ⚠️ Warnings and retries
- ❌ Errors and failures
- 📊 Data collection statistics

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes with proper TypeScript types
4. Test both file and server modes
5. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details.

## ❓ Troubleshooting

### Common Issues

**Login Failed**: Check your credentials in config.json or environment variables

**No Dropdown Options Found**: The scraper now automatically checks utility checkboxes first

**API Key Invalid**: Ensure the API key follows the format: `RANDOMSTRING+USERNAME+PASSWORD`

**Rate Limited**: Wait for the rate limit window to reset or adjust the rate limit settings

**Connection Errors**: Check your network connection and Provident portal availability

### Debug Mode

Enable debug mode by saving HTML files:

```bash
# HTML files are automatically saved to the output directory:
# - reports-page.html (initial page)
# - reports-page-updated.html (after checkbox selection)
# - login-debug.html (if login fails)
```

## 🆘 Support

For issues and support:

1. Check the troubleshooting section above
2. Review the generated HTML debug files
3. Check the application logs for detailed error messages
4. Ensure your Provident credentials are correct and active

---

## Special Thanks

Special thanks to the original [meterconnex-usage-reporter](https://github.com/meeoh/meterconnex-usage-reporter) repository, which provided the initial inspiration and ideas for this project.

## Disclaimer

This project is not affiliated with, endorsed by, or connected to Provident or MeterConnex in any way. Use this tool responsibly and in accordance with the website's terms of service. The authors assume no responsibility for any issues arising from the use of this software.