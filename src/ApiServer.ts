import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import * as crypto from 'crypto';
import { ProvidentScraper } from './ProvidentScraper';
import {
  ApiRequest,
  ApiResponse,
  ServerConfig,
  ScraperConfig
} from './types';

interface AuthenticatedRequest extends Request {
  body: ApiRequest;
}

export class ApiServer {
  private app: Express;
  private scraper: ProvidentScraper;
  private config: ServerConfig;
  private rateLimiter: RateLimiterMemory;
  private apiKeyPrefix: string;
  private username: string;
  private password: string;

  constructor(config: ServerConfig, scraperConfig: ScraperConfig) {
    this.app = express();
    this.config = config;
    this.apiKeyPrefix = config.apiKeyPrefix;
    this.username = scraperConfig.username;
    this.password = scraperConfig.password;

    this.scraper = new ProvidentScraper(scraperConfig);

    // Rate limiting
    this.rateLimiter = new RateLimiterMemory({
      points: config.rateLimitMaxRequests,
      duration: config.rateLimitWindowMs / 1000,
    });

    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    // Security
    this.app.use(helmet());

    // CORS
    this.app.use(cors({
      origin: this.config.corsOrigins.length > 0 ? this.config.corsOrigins : true,
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'Authorization']
    }));

    // Body parsing
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Rate limiting middleware
    this.app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        await this.rateLimiter.consume(req.ip || 'unknown');
        next();
      } catch (rejRes) {
        res.status(429).json({
          success: false,
          timestamp: new Date().toISOString(),
          error: 'Too many requests. Please try again later.',
        });
      }
    });

    // Request logging
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      console.log(`${new Date().toISOString()} - ${req.method} ${req.path} - ${req.ip}`);
      next();
    });
  }

  private setupRoutes(): void {
    // Health check endpoint
    this.app.get('/health', (req: Request, res: Response) => {
      res.json({
        success: true,
        timestamp: new Date().toISOString(),
        status: 'healthy',
        version: '2.0.0'
      });
    });

    // API documentation endpoint
    this.app.get('/api/docs', (req: Request, res: Response) => {
      res.json({
        title: 'Provident Utility Scraper API',
        version: '2.0.0',
        description: 'API for scraping utility data from Provident portal',
        endpoints: {
          'POST /api/scrape': {
            description: 'Scrape utility data for a specific date',
            requestBody: {
              date: 'string (YYYY-MM-DD format) - for single day',
              startDate: 'string (YYYY-MM-DD format) - for date range start',
              endDate: 'string (YYYY-MM-DD format) - for date range end',
              apiKey: 'string (RANDOMSTRING+USERNAME+PASSWORD format)'
            },
            responses: {
              200: 'Successful scraping result',
              400: 'Invalid request format',
              401: 'Invalid API key',
              429: 'Rate limit exceeded',
              500: 'Server error'
            }
          },
          'GET /health': {
            description: 'Health check endpoint',
            responses: {
              200: 'Server status'
            }
          }
        }
      });
    });

    // Main scraping endpoint
    this.app.post('/api/scrape', this.authenticateApiKey.bind(this), this.handleScrapeRequest.bind(this));

    // 404 handler
    this.app.use('*', (req: Request, res: Response) => {
      res.status(404).json({
        success: false,
        timestamp: new Date().toISOString(),
        error: 'Endpoint not found. Check /api/docs for available endpoints.'
      });
    });

    // Error handler
    this.app.use((error: Error, req: Request, res: Response, next: NextFunction) => {
      console.error('Server error:', error);
      res.status(500).json({
        success: false,
        timestamp: new Date().toISOString(),
        error: 'Internal server error'
      });
    });
  }

  private authenticateApiKey(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const { apiKey } = req.body;

    if (!apiKey) {
      res.status(400).json({
        success: false,
        timestamp: new Date().toISOString(),
        error: 'API key is required'
      });
      return;
    }

    // Validate API key format: RANDOMSTRING+USERNAME+PASSWORD
    if (!this.validateApiKey(apiKey)) {
      res.status(401).json({
        success: false,
        timestamp: new Date().toISOString(),
        error: 'Invalid API key format'
      });
      return;
    }

    console.log('✅ API key validated successfully');
    next();
  }

  private validateApiKey(apiKey: string): boolean {
    try {
      // Expected format: RANDOMSTRING+USERNAME+PASSWORD
      const expectedSuffix = `+${this.username}+${this.password}`;

      if (!apiKey.endsWith(expectedSuffix)) {
        console.log('❌ API key does not end with expected username+password');
        return false;
      }

      // Extract the random prefix
      const prefix = apiKey.substring(0, apiKey.length - expectedSuffix.length);

      if (prefix.length < 8) {
        console.log('❌ API key prefix too short');
        return false;
      }

      // Check if prefix matches our configured prefix (if any)
      if (this.apiKeyPrefix && !prefix.startsWith(this.apiKeyPrefix)) {
        console.log('❌ API key prefix does not match expected prefix');
        return false;
      }

      return true;
    } catch (error) {
      console.log('❌ Error validating API key:', (error as Error).message);
      return false;
    }
  }

  private async handleScrapeRequest(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { date, startDate, endDate } = req.body;

      // Determine which date parameters to use
      let targetStartDate = startDate || date;
      let targetEndDate = endDate;

      // Validate at least one date is provided
      if (!targetStartDate) {
        res.status(400).json({
          success: false,
          timestamp: new Date().toISOString(),
          error: 'Either date or startDate must be provided. Use YYYY-MM-DD format.'
        });
        return;
      }

      // Validate date formats
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;
      if (!datePattern.test(targetStartDate)) {
        res.status(400).json({
          success: false,
          timestamp: new Date().toISOString(),
          error: 'Invalid start date format. Use YYYY-MM-DD format.'
        });
        return;
      }

      if (targetEndDate && !datePattern.test(targetEndDate)) {
        res.status(400).json({
          success: false,
          timestamp: new Date().toISOString(),
          error: 'Invalid end date format. Use YYYY-MM-DD format.'
        });
        return;
      }

      // Validate dates are not in the future
      const today = new Date();
      today.setHours(23, 59, 59, 999);

      const startDateObj = new Date(targetStartDate);
      if (startDateObj > today) {
        res.status(400).json({
          success: false,
          timestamp: new Date().toISOString(),
          error: 'Cannot scrape data for future dates.'
        });
        return;
      }

      if (targetEndDate) {
        const endDateObj = new Date(targetEndDate);
        if (endDateObj > today) {
          res.status(400).json({
            success: false,
            timestamp: new Date().toISOString(),
            error: 'Cannot scrape data for future dates.'
          });
          return;
        }

        if (endDateObj < startDateObj) {
          res.status(400).json({
            success: false,
            timestamp: new Date().toISOString(),
            error: 'End date cannot be before start date.'
          });
          return;
        }
      }

      // Validate dates are not too old (optional - prevent abuse)
      const oneYearAgo = new Date();
      oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

      if (startDateObj < oneYearAgo) {
        res.status(400).json({
          success: false,
          timestamp: new Date().toISOString(),
          error: 'Cannot scrape data older than one year.'
        });
        return;
      }

      const dateRangeString = targetEndDate ? `${targetStartDate} to ${targetEndDate}` : targetStartDate;
      console.log(`🚀 Starting scrape request for date range: ${dateRangeString}`);

      // Perform the scraping
      const scrapingResult = await this.scraper.run(targetStartDate, targetEndDate);

      const response: ApiResponse = {
        success: true,
        timestamp: new Date().toISOString(),
        data: scrapingResult
      };

      console.log(`✅ Scrape completed successfully for ${dateRangeString}`);
      res.json(response);

    } catch (error) {
      console.error('❌ Scraping failed:', (error as Error).message);

      const response: ApiResponse = {
        success: false,
        timestamp: new Date().toISOString(),
        error: (error as Error).message
      };

      res.status(500).json(response);
    }
  }

  public start(): Promise<void> {
    return new Promise((resolve) => {
      this.app.listen(this.config.port, () => {
        console.log(`🌐 API Server started successfully!`);
        console.log(`📍 Server URL: http://localhost:${this.config.port}`);
        console.log(`📚 API Documentation: http://localhost:${this.config.port}/api/docs`);
        console.log(`❤️  Health Check: http://localhost:${this.config.port}/health`);
        console.log(`🔑 API Key Format: RANDOMSTRING+${this.username}+[PASSWORD]`);
        console.log(`⚡ Rate Limit: ${this.config.rateLimitMaxRequests} requests per ${this.config.rateLimitWindowMs / 1000} seconds`);
        console.log('📝 Ready to accept scraping requests!');
        resolve();
      });
    });
  }

  public getApp(): Express {
    return this.app;
  }
}

// Utility function to generate a sample API key
export function generateSampleApiKey(username: string, password: string, randomPrefix?: string): string {
  const prefix = randomPrefix || crypto.randomBytes(16).toString('hex');
  return `${prefix}+${username}+${password}`;
}

// Utility function to parse API key components
export function parseApiKey(apiKey: string): { prefix: string; username: string; password: string } | null {
  try {
    const parts = apiKey.split('+');
    if (parts.length !== 3) {
      return null;
    }

    return {
      prefix: parts[0],
      username: parts[1],
      password: parts[2]
    };
  } catch {
    return null;
  }
}