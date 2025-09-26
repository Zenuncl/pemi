import * as https from 'https';
import * as fs from 'fs';
import { URL, URLSearchParams } from 'url';
import * as path from 'path';
import {
  CookieObject,
  SessionData,
  UtilityReading,
  ScrapingResult,
  CheckboxInfo,
  TableData,
  RequestOptions,
  HttpResponse,
  UtilityType,
  ScraperConfig
} from './types';

export class ProvidentScraper {
  private username: string;
  private password: string;
  private cookies: Map<string, CookieObject> = new Map();
  private cookieJar: string[] = [];
  private viewState: string = '';
  private viewStateGenerator: string = '';
  private eventValidation: string = '';
  private sessionData: SessionData = {
    isAuthenticated: false,
    lastActivity: null,
    sessionId: null
  };
  private outputDir: string;

  constructor(config: ScraperConfig) {
    this.username = config.username;
    this.password = config.password;
    this.outputDir = config.outputDir || './output';

    // Ensure output directory exists
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  private parseCookie(cookieString: string): void {
    const parts = cookieString.split(';');
    const nameValue = parts[0].trim();
    const [name, value = ''] = nameValue.split('=');

    const cookieObj: CookieObject = {
      name: name.trim(),
      value: value.trim(),
      httpOnly: parts.some(part => part.trim().toLowerCase() === 'httponly'),
      secure: parts.some(part => part.trim().toLowerCase() === 'secure'),
      sameSite: null,
      path: '/',
      domain: null,
      expires: null,
      maxAge: null
    };

    // Parse additional attributes
    parts.slice(1).forEach(part => {
      const [attr, attrValue] = part.trim().split('=');
      const attrLower = attr.toLowerCase();

      switch (attrLower) {
        case 'path':
          cookieObj.path = attrValue || '/';
          break;
        case 'domain':
          cookieObj.domain = attrValue;
          break;
        case 'expires':
          cookieObj.expires = new Date(attrValue);
          break;
        case 'max-age':
          cookieObj.maxAge = parseInt(attrValue);
          break;
        case 'samesite':
          cookieObj.sameSite = attrValue || 'lax';
          break;
      }
    });

    this.cookies.set(cookieObj.name, cookieObj);
    this.cookieJar = this.cookieJar.filter(c => !c.startsWith(cookieObj.name + '='));
    this.cookieJar.push(nameValue);
  }

  private getCookieString(): string {
    const validCookies: string[] = [];
    const now = new Date();

    for (const [name, cookie] of this.cookies) {
      if (cookie.expires && cookie.expires < now) {
        this.cookies.delete(name);
        continue;
      }

      if (cookie.maxAge && cookie.maxAge <= 0) {
        this.cookies.delete(name);
        continue;
      }

      validCookies.push(`${cookie.name}=${cookie.value}`);
    }

    return validCookies.join('; ');
  }

  private updateSessionData(): void {
    this.sessionData.lastActivity = new Date();

    const aspNetSessionId = this.cookies.get('ASP.NET_SessionId');
    const aspxAuth = this.cookies.get('.ASPXAUTH');

    if (aspNetSessionId) {
      this.sessionData.sessionId = aspNetSessionId.value;
      console.log(`ASP.NET Session ID: ${aspNetSessionId.value}`);
    }

    if (aspxAuth) {
      this.sessionData.isAuthenticated = true;
      console.log(`ASPX Auth cookie found: ${aspxAuth.value.substring(0, 20)}...`);
    }

  }

  private hasValidAspNetAuth(): boolean {
    const aspxAuth = this.cookies.get('.ASPXAUTH');
    const sessionId = this.cookies.get('ASP.NET_SessionId');

    return !!(aspxAuth && aspxAuth.value && sessionId && sessionId.value);
  }

  private saveCookiesToFile(filename: string = 'cookies.json'): void {
    const cookieData = {
      cookies: Object.fromEntries(this.cookies),
      sessionData: this.sessionData,
      timestamp: new Date().toISOString()
    };
    const filepath = path.join(this.outputDir, filename);
    fs.writeFileSync(filepath, JSON.stringify(cookieData, null, 2));
    console.log(`Cookies saved to ${filepath}`);
  }

  private loadCookiesFromFile(filename: string = 'cookies.json'): boolean {
    try {
      const filepath = path.join(this.outputDir, filename);
      if (fs.existsSync(filepath)) {
        const cookieData = JSON.parse(fs.readFileSync(filepath, 'utf8'));

        this.cookies.clear();
        this.cookieJar = [];

        for (const [name, cookie] of Object.entries(cookieData.cookies)) {
          const cookieObj = cookie as CookieObject;
          const now = new Date();
          if (cookieObj.expires && new Date(cookieObj.expires) < now) {
            continue;
          }

          this.cookies.set(name, cookieObj);
          this.cookieJar.push(`${cookieObj.name}=${cookieObj.value}`);
        }

        if (cookieData.sessionData) {
          this.sessionData = cookieData.sessionData;
        }

        console.log(`Loaded ${this.cookies.size} cookies from ${filepath}`);
        return true;
      }
    } catch (error) {
      console.log(`Failed to load cookies from ${filename}:`, (error as Error).message);
    }
    return false;
  }

  private parseUtilityKey(apiUtilityKey: string): { displayName: string; normalizedName: string; unit: string | null; originalKey: string } {
    const unitMatch = apiUtilityKey.match(/\(([^)]+)\)$/);
    const unit = unitMatch ? unitMatch[1] : null;

    const utilityName = apiUtilityKey.replace(/\s*\([^)]+\)$/, '').trim();
    const normalizedName = utilityName.toLowerCase().replace(/\s+/g, '_');

    return {
      displayName: utilityName,
      normalizedName: normalizedName,
      unit: unit,
      originalKey: apiUtilityKey
    };
  }

  private parseUtilityTypeForPlaceholder(utilityType: string): { normalizedName: string; unit: string | null } {
    const utilityMappings: Record<string, { normalizedName: string; unit: string }> = {
      'Cold Water': { normalizedName: 'cold_water', unit: 'm3' },
      'Hot Water': { normalizedName: 'hot_water', unit: 'm3' },
      'Electricity': { normalizedName: 'electricity', unit: 'kWh' }
    };

    return utilityMappings[utilityType] || {
      normalizedName: utilityType.toLowerCase().replace(/\s+/g, '_'),
      unit: null
    };
  }

  private identifyUtilityType(utilityText: string): UtilityType | 'Unknown' {
    const text = utilityText.toLowerCase();

    if (text.includes('cold') && text.includes('water')) {
      return 'Cold Water';
    }
    if (text.includes('hot') && text.includes('water')) {
      return 'Hot Water';
    }
    if (text.includes('electric') || text.includes('power') || text.includes('kwh')) {
      return 'Electricity';
    }

    if (text.includes('water') && !text.includes('hot')) {
      return 'Cold Water';
    }
    if (text.includes('elec')) {
      return 'Electricity';
    }

    return 'Unknown';
  }

  private parseNumeric(value: string | number): number | null {
    if (!value || (typeof value !== 'string' && typeof value !== 'number')) return null;

    if (typeof value === 'number') return value;

    const cleaned = value.replace(/[,$]/g, '').trim();
    const parsed = parseFloat(cleaned);

    return isNaN(parsed) ? null : parsed;
  }

  private cleanupSession(): void {
    const now = new Date();
    let removedCount = 0;

    for (const [name, cookie] of this.cookies) {
      if (cookie.expires && cookie.expires < now) {
        this.cookies.delete(name);
        removedCount++;
      }
      else if (cookie.maxAge !== null && cookie.maxAge <= 0) {
        this.cookies.delete(name);
        removedCount++;
      }
    }

    if (removedCount > 0) {
      console.log(`Cleaned up ${removedCount} expired cookies`);
      this.cookieJar = Array.from(this.cookies.values()).map(c => `${c.name}=${c.value}`);
    }

    this.updateSessionData();
  }

  private async request(options: RequestOptions, postData: string | null = null, followRedirects: boolean = true, maxRedirects: number = 5): Promise<HttpResponse> {
    return new Promise((resolve, reject) => {
      const req = https.request(options, async (res) => {
        let data = '';

        if (res.headers['set-cookie']) {
          res.headers['set-cookie'].forEach(cookie => {
            this.parseCookie(cookie);
          });
          this.updateSessionData();
        }

        if (followRedirects && (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location && maxRedirects > 0) {
          console.log(`Following redirect to: ${res.headers.location}`);

          const redirectUrl = new URL(res.headers.location, `https://${options.hostname}`);
          const redirectOptions: RequestOptions = {
            hostname: redirectUrl.hostname,
            path: redirectUrl.pathname + redirectUrl.search,
            method: 'GET',
            headers: {
              'Cookie': this.getCookieString(),
              'User-Agent': options.headers['User-Agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
          };

          try {
            const redirectResponse = await this.request(redirectOptions, null, true, maxRedirects - 1);
            resolve(redirectResponse);
          } catch (error) {
            reject(error);
          }
          return;
        }

        res.on('data', chunk => data += chunk);
        res.on('end', () => resolve({
          statusCode: res.statusCode || 0,
          headers: res.headers as Record<string, string | string[]>,
          body: data,
          finalUrl: `https://${options.hostname}${options.path}`
        }));
      });

      req.on('error', reject);

      if (postData) {
        req.write(postData);
      }

      req.end();
    });
  }

  private extractFormValues(html: string): { viewState: string; viewStateGenerator: string; eventValidation: string } {
    const viewStateMatch = html.match(/<input[^>]*name="__VIEWSTATE"[^>]*value="([^"]+)"/);
    const viewStateGenMatch = html.match(/<input[^>]*name="__VIEWSTATEGENERATOR"[^>]*value="([^"]+)"/);
    const eventValidationMatch = html.match(/<input[^>]*name="__EVENTVALIDATION"[^>]*value="([^"]+)"/);

    if (viewStateMatch) this.viewState = viewStateMatch[1];
    if (viewStateGenMatch) this.viewStateGenerator = viewStateGenMatch[1];
    if (eventValidationMatch) this.eventValidation = eventValidationMatch[1];

    return {
      viewState: this.viewState,
      viewStateGenerator: this.viewStateGenerator,
      eventValidation: this.eventValidation
    };
  }

  private extractTables(html: string): TableData[] {
    const tables: TableData[] = [];
    const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
    let tableMatch;

    while ((tableMatch = tableRegex.exec(html)) !== null) {
      const tableHtml = tableMatch[1];
      const headers: string[] = [];
      const rows: string[][] = [];

      const headerRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
      let headerMatch;
      while ((headerMatch = headerRegex.exec(tableHtml)) !== null) {
        headers.push(this.cleanHtml(headerMatch[1]));
      }

      const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let rowMatch;
      while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
        const rowHtml = rowMatch[1];
        const cells: string[] = [];
        const cellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
        let cellMatch;
        while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
          cells.push(this.cleanHtml(cellMatch[1]));
        }
        if (cells.length > 0) {
          rows.push(cells);
        }
      }

      if (headers.length > 0 || rows.length > 0) {
        tables.push({ headers, rows });
      }
    }

    return tables;
  }

  private cleanHtml(html: string): string {
    return html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim();
  }

  private async checkUtilityBoxes(htmlContent: string): Promise<string> {
    console.log('Looking for utility checkboxes (jstree)...');

    const checkboxRegex = /<a[^>]*class="[^"]*jstree-anchor[^"]*"[^>]*id="([^"]+)"[^>]*title="[^"]*"[^>]*>[\s\S]*?<\/a>/gi;
    let checkboxMatch;
    const checkboxes: CheckboxInfo[] = [];

    while ((checkboxMatch = checkboxRegex.exec(htmlContent)) !== null) {
      const checkboxHtml = checkboxMatch[0];
      const checkboxId = checkboxMatch[1];

      if (checkboxHtml.includes('Cold Water') ||
          checkboxHtml.includes('Hot Water') ||
          checkboxHtml.includes('Electricity') ||
          checkboxHtml.includes('kWh') ||
          checkboxHtml.includes('m3') ||
          checkboxHtml.toLowerCase().includes('water') ||
          checkboxHtml.toLowerCase().includes('electric')) {

        const textMatch = checkboxHtml.match(/>([^<]+)<\/a>$/);
        const displayText = textMatch ? textMatch[1].trim() : 'Unknown';

        const titleMatch = checkboxHtml.match(/title="([^"]+)"/);
        const titleText = titleMatch ? titleMatch[1] : '';

        checkboxes.push({
          id: checkboxId,
          text: displayText,
          title: titleText,
          html: checkboxHtml
        });

      }
    }

    if (checkboxes.length === 0) {
      console.log('No utility checkboxes found');
      return htmlContent;
    }

    console.log(`Found ${checkboxes.length} utility checkboxes to check`);

    let currentContent = htmlContent;

    for (const checkbox of checkboxes) {
      console.log(`Checking checkbox: ${checkbox.text}`);

      try {
        this.extractFormValues(currentContent);

        const params = new URLSearchParams();
        params.append('__VIEWSTATE', this.viewState);
        params.append('__VIEWSTATEGENERATOR', this.viewStateGenerator);
        params.append('__EVENTVALIDATION', this.eventValidation);
        params.append('__EVENTTARGET', checkbox.id.replace('_anchor', ''));
        params.append('__EVENTARGUMENT', '');

        const postData = params.toString();

        const checkboxResponse = await this.request({
          hostname: 'provident.meterconnex.com',
          path: '/secure/QuickUsageReports.aspx',
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': postData.length.toString(),
            'Cookie': this.getCookieString(),
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Referer': 'https://provident.meterconnex.com/secure/QuickUsageReports.aspx'
          }
        }, postData);

        currentContent = checkboxResponse.body;
        console.log(`✅ Checked ${checkbox.text}`);

        await new Promise(resolve => setTimeout(resolve, 300));

      } catch (error) {
        console.error(`❌ Error checking checkbox ${checkbox.text}:`, (error as Error).message);
      }
    }

    return currentContent;
  }

  public async verifyLogin(): Promise<boolean> {
    console.log('Verifying login status...');

    if (!this.hasValidAspNetAuth()) {
      console.log('Missing required ASP.NET authentication cookies');
      return false;
    }

    this.cleanupSession();

    const testResponse = await this.request({
      hostname: 'provident.meterconnex.com',
      path: '/secure/home.aspx',
      method: 'GET',
      headers: {
        'Cookie': this.getCookieString(),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    console.log(`Login verification response status: ${testResponse.statusCode}`);
    console.log(`Final verification URL: ${testResponse.finalUrl}`);

    if (testResponse.finalUrl && (
        testResponse.finalUrl.includes('/secure/Dashboard') ||
        testResponse.finalUrl.includes('/secure/home.aspx') ||
        testResponse.finalUrl.includes('/secure/')
    )) {
      console.log('Successfully redirected to secure area - session valid');
      return true;
    }

    if (testResponse.finalUrl && (
        testResponse.finalUrl.includes('Default.aspx') ||
        testResponse.finalUrl.includes('/login')
    )) {
      console.log('Redirected to login page - session invalid');
      return false;
    }

    if (testResponse.statusCode === 200) {
      const hasLoginForm = testResponse.body.includes('type="password"') ||
                          (testResponse.body.includes('Username') && testResponse.body.includes('Password'));

      if (!hasLoginForm && testResponse.body.length > 500) {
        console.log('Received substantial content without login form - session likely valid');
        return true;
      }
    }

    console.log('Could not verify login status - session may be invalid');
    return false;
  }

  public async login(): Promise<boolean> {
    console.log('Getting login page...');

    if (this.loadCookiesFromFile()) {
      console.log('Loaded existing cookies, checking if still valid...');
      if (await this.verifyLogin()) {
        console.log('Already logged in with saved session!');
        return true;
      } else {
        console.log('Saved session expired, proceeding with fresh login');
        this.cookies.clear();
        this.cookieJar = [];
        this.sessionData.isAuthenticated = false;
      }
    }

    if (await this.verifyLogin()) {
      console.log('Already logged in!');
      return true;
    }

    const loginPageResponse = await this.request({
      hostname: 'provident.meterconnex.com',
      path: '/login/',
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });

    console.log('Modern login page loaded');

    const loginData = {
      username: this.username,
      password: this.password,
      rememberMe: false
    };

    const postData = JSON.stringify(loginData);

    console.log('Attempting AJAX login...');

    const loginResponse = await this.request({
      hostname: 'provident.meterconnex.com',
      path: '/login/LoginService.aspx/ProcessLogin',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': postData.length.toString(),
        'Cookie': this.getCookieString(),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://provident.meterconnex.com/login/',
        'X-Requested-With': 'XMLHttpRequest'
      }
    }, postData);

    console.log(`Login response status: ${loginResponse.statusCode}`);
    console.log(`Login response body length: ${loginResponse.body.length}`);

    let loginResult: any = null;
    try {
      const jsonResponse = JSON.parse(loginResponse.body);
      if (jsonResponse.d) {
        loginResult = JSON.parse(jsonResponse.d);
        console.log(`Login result: success=${loginResult.success}, msg=${loginResult.msg || 'none'}`);
      }
    } catch (error) {
      console.log('Failed to parse login response as JSON:', (error as Error).message);
      console.log('Response body:', loginResponse.body.substring(0, 200));
    }

    if (loginResult && loginResult.success) {
      console.log('✅ LoginService reported success');

      await new Promise(resolve => setTimeout(resolve, 1000));

      const loginSuccess = await this.verifyLogin();

      if (loginSuccess) {
        console.log('✅ Login successful and verified!');
        this.saveCookiesToFile();
        console.log('Session cookies saved for future requests');
        return true;
      } else {
        console.log('⚠️  LoginService succeeded but verification failed');
      }
    } else {
      console.log('❌ LoginService reported failure');
      if (loginResult) {
        console.log(`Error message: ${loginResult.msg}`);
      }
    }

    console.log('Attempting fallback verification...');
    const fallbackSuccess = await this.verifyLogin();

    if (fallbackSuccess) {
      console.log('✅ Fallback verification successful!');
      this.saveCookiesToFile();
      console.log('Session cookies saved for future requests');
      return true;
    } else {
      console.log('❌ Login failed verification');
      const debugFile = path.join(this.outputDir, 'login-debug.html');
      fs.writeFileSync(debugFile, loginResponse.body);
      console.log(`Login response saved to ${debugFile} for debugging`);
      return false;
    }
  }

  private async getMeterTreeRootNodes(): Promise<any[]> {
    console.log('Getting meter tree root nodes from API...');

    const response = await this.request({
      hostname: 'provident.meterconnex.com',
      path: '/api/internal/metertree/rootnodes?depth=2',
      method: 'GET',
      headers: {
        'Cookie': this.getCookieString(),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://provident.meterconnex.com/secure/QuickUsageReports.aspx'
      }
    });

    if (response.statusCode !== 200) {
      throw new Error(`Meter tree API request failed with status ${response.statusCode}`);
    }

    try {
      const data = JSON.parse(response.body);
      console.log(`API returned ${data.length} tree nodes`);
      return data;
    } catch (error) {
      console.error('Failed to parse meter tree API response as JSON:', (error as Error).message);
      console.log('Response body:', response.body.substring(0, 500));
      throw new Error('Invalid JSON response from meter tree API');
    }
  }

  private extractMeterIdsFromApi(apiData: any[]): Array<{ id: string; title: string; utilityType: UtilityType | 'Unknown' }> {
    console.log('Extracting meter IDs from API response...');

    const meterIds: Array<{ id: string; title: string; utilityType: UtilityType | 'Unknown' }> = [];

    const meterNodes = apiData.filter(node => node.id && node.id.startsWith('MP:'));

    for (const node of meterNodes) {
      const meterId = node.id;
      const titleText = node.a_attr && node.a_attr.title ? node.a_attr.title : node.text;

      if (titleText.includes('Cold Water') ||
          titleText.includes('Hot Water') ||
          titleText.includes('Electricity') ||
          titleText.includes('kWh') ||
          titleText.includes('m3') ||
          titleText.toLowerCase().includes('water') ||
          titleText.toLowerCase().includes('electric')) {

        const utilityType = this.identifyUtilityType(titleText);

        meterIds.push({
          id: meterId,
          title: titleText,
          utilityType: utilityType
        });

      }
    }

    console.log(`Extracted ${meterIds.length} meter IDs from API response`);
    return meterIds;
  }

  private async callQuickReportApi(meterIds: Array<{ id: string; title: string; utilityType: UtilityType | 'Unknown' }>, startDate: string, endDate: string): Promise<any> {
    console.log(`Calling quick report API with ${meterIds.length} meters...`);

    const meterList = meterIds.map(meter => meter.id).join(',');

    const apiUrl = `/api/internal/reports/quickreport?meterlist=${encodeURIComponent(meterList)}&startDate=${startDate}&endDate=${endDate}&aggregateGroups=false&includeDeactivated=false`;

    console.log(`API URL: https://provident.meterconnex.com${apiUrl}`);

    const response = await this.request({
      hostname: 'provident.meterconnex.com',
      path: apiUrl,
      method: 'GET',
      headers: {
        'Cookie': this.getCookieString(),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://provident.meterconnex.com/secure/QuickUsageReports.aspx'
      }
    });

    if (response.statusCode !== 200) {
      throw new Error(`API request failed with status ${response.statusCode}`);
    }

    try {
      const data = JSON.parse(response.body);
      console.log(`API returned ${data.length || 0} records`);
      return data;
    } catch (error) {
      console.error('Failed to parse API response as JSON:', (error as Error).message);
      console.log('Response body:', response.body.substring(0, 500));
      throw new Error('Invalid JSON response from API');
    }
  }

  private processApiResponseData(apiData: any, meterIds: Array<{ id: string; title: string; utilityType: UtilityType | 'Unknown' }>): Record<string, any[]> {
    const processedData: Record<string, any[]> = {};

    console.log(`Processing API data: ${JSON.stringify(apiData).substring(0, 200)}...`);
    console.log(`API data type: ${typeof apiData}, is array: ${Array.isArray(apiData)}`);

    if (apiData && typeof apiData === 'object' && !Array.isArray(apiData)) {
      for (const [apiUtilityKey, records] of Object.entries(apiData)) {
        console.log(`Processing utility category: ${apiUtilityKey} with ${Array.isArray(records) ? (records as any[]).length : 0} records`);

        if (!Array.isArray(records)) {
          console.log(`Skipping ${apiUtilityKey} - not an array`);
          continue;
        }

        const utilityInfo = this.parseUtilityKey(apiUtilityKey);
        const utilityType = utilityInfo.displayName;

        console.log(`Mapped ${apiUtilityKey} → ${utilityType}`);

        if (!processedData[utilityType]) {
          processedData[utilityType] = [];
        }

        for (const record of records) {
          const matchingMeter = meterIds.find(meter => {
            const meterIdNum = meter.id.replace('MP:', '');
            return record.ID && record.ID.toString() === meterIdNum;
          });

          const reading = {
            utilityType: utilityType,
            normalizedName: utilityInfo.normalizedName,
            unit: utilityInfo.unit,
            name: matchingMeter ? matchingMeter.title : (record.Name || 'Unknown'),
            meterNumber: matchingMeter ? matchingMeter.id : (record['Meter #'] || 'Unknown'),
            startRead: typeof record.Previous === 'number' ? record.Previous : this.parseNumeric(record.Previous),
            endRead: typeof record.Current === 'number' ? record.Current : this.parseNumeric(record.Current),
            consumption: typeof record.Total === 'number' ? record.Total : this.parseNumeric(record.Total),
            dailyAvg: record['Daily Average'] !== 'NaN' && record['Daily Average'] !== null ?
              (typeof record['Daily Average'] === 'number' ? record['Daily Average'] : this.parseNumeric(record['Daily Average'])) : null,
            rawData: record
          };

          if (!reading.consumption && reading.startRead !== null && reading.endRead !== null) {
            reading.consumption = reading.endRead - reading.startRead;
          }


          processedData[utilityType].push(reading);
        }
      }
    }

    for (const meter of meterIds) {
      const utilityType = meter.utilityType;
      if (utilityType === 'Unknown') continue;

      if (!processedData[utilityType] || processedData[utilityType].length === 0) {
        if (!processedData[utilityType]) {
          processedData[utilityType] = [];
        }

        console.log(`No API data found for meter ${meter.id} (${utilityType}), adding placeholder`);

        const placeholderUtilityInfo = this.parseUtilityTypeForPlaceholder(utilityType);

        processedData[utilityType].push({
          utilityType: utilityType,
          normalizedName: placeholderUtilityInfo.normalizedName,
          unit: placeholderUtilityInfo.unit,
          name: meter.title || 'Unknown',
          meterNumber: meter.id,
          startRead: null,
          endRead: null,
          consumption: null,
          dailyAvg: null,
          rawData: null,
          note: 'No data available for this date range'
        });
      }
    }

    return processedData;
  }

  public async getUsageReports(targetDate?: string, endDate?: string): Promise<ScrapingResult> {
    console.log('\nGetting usage reports using internal API...');

    if (!targetDate) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      targetDate = yesterday.toISOString().split('T')[0];
    }

    if (!endDate) {
      endDate = targetDate;
    }

    console.log(`Date range for reports: ${targetDate} to ${endDate}`);

    if (!(await this.verifyLogin())) {
      throw new Error('Not logged in - cannot access API');
    }

    console.log('Getting meter IDs from API...');
    const apiTreeData = await this.getMeterTreeRootNodes();
    const meterIds = this.extractMeterIdsFromApi(apiTreeData);

    if (meterIds.length === 0) {
      throw new Error('No meter IDs found from API');
    }

    const targetUtilities = ['Cold Water', 'Hot Water', 'Electricity'];
    const filteredMeterIds = meterIds.filter(meter => targetUtilities.includes(meter.utilityType as string));

    console.log(`Found ${filteredMeterIds.length} meters for target utilities`);

    if (filteredMeterIds.length === 0) {
      throw new Error('No meters found for target utilities (Cold Water, Hot Water, Electricity)');
    }

    const apiData = await this.callQuickReportApi(filteredMeterIds, targetDate, endDate);
    const processedData = this.processApiResponseData(apiData, filteredMeterIds);

    const allData: ScrapingResult = {
      success: true,
      scrapeTime: new Date().toISOString(),
      targetDate: targetDate,
      readings: {},
      metadata: {
        scrapeTime: new Date().toISOString(),
        targetDate: targetDate,
        loginSuccess: true,
        reportsPageUrl: 'API',
        checkboxesChecked: true
      }
    };

    for (const [utilityType, readings] of Object.entries(processedData)) {
      allData.readings[utilityType] = readings.map(reading => ({
        Name: reading.name,
        "Meter #": reading.meterNumber,
        "Start Read": reading.startRead,
        "End Read": reading.endRead,
        "Consumption": reading.consumption,
        "Daily Avg": reading.dailyAvg,
        Unit: reading.unit,
        UtilityType: reading.utilityType,
        StartDate: targetDate,
        EndDate: endDate
      })) as any;

      console.log(`✅ Found ${readings.length} readings for ${utilityType}`);
    }

    return allData;
  }

  private async setDateAndSubmit(htmlContent: string, targetDate: string): Promise<HttpResponse> {
    this.extractFormValues(htmlContent);

    const dateInputMatch = htmlContent.match(/<input[^>]*type="(?:date|text)"[^>]*name="([^"]*(?:date|Date)[^"]*)"[^>]*>/i);
    const dateFieldName = dateInputMatch ? dateInputMatch[1] : null;

    const submitMatch = htmlContent.match(/<input[^>]*type="submit"[^>]*name="([^"]+)"[^>]*value="[^"]*(?:search|view|submit|go)[^"]*"/i) ||
                       htmlContent.match(/<input[^>]*type="submit"[^>]*name="([^"]+)"/);

    const submitButtonName = submitMatch ? submitMatch[1] : null;

    console.log(`Date field: ${dateFieldName}, Submit button: ${submitButtonName}`);

    const params = new URLSearchParams();
    params.append('__VIEWSTATE', this.viewState);
    params.append('__VIEWSTATEGENERATOR', this.viewStateGenerator);
    params.append('__EVENTVALIDATION', this.eventValidation);

    if (dateFieldName) {
      const [year, month, day] = targetDate.split('-');
      const formattedDate = `${month}/${day}/${year}`;
      params.append(dateFieldName, formattedDate);
      console.log(`Setting date field ${dateFieldName} to ${formattedDate}`);
    }

    if (submitButtonName) {
      params.append(submitButtonName, 'Submit');
    }

    const postData = params.toString();

    const response = await this.request({
      hostname: 'provident.meterconnex.com',
      path: '/secure/QuickUsageReports.aspx',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': postData.length.toString(),
        'Cookie': this.getCookieString(),
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Referer': 'https://provident.meterconnex.com/secure/QuickUsageReports.aspx'
      }
    }, postData);

    return response;
  }

  private extractReadingData(htmlContent: string, utilityType: string): UtilityReading[] {
    const readings: UtilityReading[] = [];
    const tables = this.extractTables(htmlContent);

    for (const table of tables) {
      if (!table.headers || table.headers.length < 4) {
        continue;
      }

      console.log(`Processing table with headers: ${table.headers.join(', ')}`);

      const nameIndex = this.findColumnIndex(table.headers, ['name', 'meter', 'location', 'service']);
      const meterIndex = this.findColumnIndex(table.headers, ['meter', 'number', 'id', '#']);
      const startIndex = this.findColumnIndex(table.headers, ['start', 'initial', 'begin']);
      const endIndex = this.findColumnIndex(table.headers, ['end', 'final', 'current']);
      const consumptionIndex = this.findColumnIndex(table.headers, ['consumption', 'usage', 'total', 'used']);
      const avgIndex = this.findColumnIndex(table.headers, ['avg', 'average', 'daily']);

      console.log(`Column indices - Name: ${nameIndex}, Meter: ${meterIndex}, Start: ${startIndex}, End: ${endIndex}, Consumption: ${consumptionIndex}, Avg: ${avgIndex}`);

      for (const row of table.rows) {
        if (row.length < 4) continue;

        const reading: UtilityReading = {
          utilityType: utilityType,
          name: nameIndex >= 0 && row[nameIndex] ? row[nameIndex] : 'Unknown',
          meterNumber: meterIndex >= 0 && row[meterIndex] ? row[meterIndex] : 'Unknown',
          startRead: startIndex >= 0 && row[startIndex] ? this.parseNumeric(row[startIndex]) : null,
          endRead: endIndex >= 0 && row[endIndex] ? this.parseNumeric(row[endIndex]) : null,
          consumption: consumptionIndex >= 0 && row[consumptionIndex] ? this.parseNumeric(row[consumptionIndex]) : null,
          dailyAvg: avgIndex >= 0 && row[avgIndex] ? this.parseNumeric(row[avgIndex]) : null,
          rawData: row
        };

        if (!reading.consumption && reading.startRead !== null && reading.endRead !== null) {
          reading.consumption = reading.endRead - reading.startRead;
        }

        readings.push(reading);
      }
    }

    return readings;
  }

  private findColumnIndex(headers: string[], searchTerms: string[]): number {
    for (let i = 0; i < headers.length; i++) {
      const header = headers[i].toLowerCase();
      for (const term of searchTerms) {
        if (header.includes(term.toLowerCase())) {
          return i;
        }
      }
    }
    return -1;
  }


  public async run(startDate?: string, endDate?: string): Promise<ScrapingResult> {
    try {
      console.log('🚀 Starting Provident utility scraper with internal API...');

      if (startDate) {
        console.log(`Using custom start date: ${startDate}`);
        if (endDate) {
          console.log(`Using custom end date: ${endDate}`);
        } else {
          endDate = startDate;
          console.log(`Using single day report for: ${startDate}`);
        }
      }

      const loginSuccess = await this.login();
      if (!loginSuccess) {
        throw new Error('❌ Login failed - check credentials and try again');
      }

      const data = await this.getUsageReports(startDate, endDate);

      const output = {
        success: true,
        scrapeTime: new Date().toISOString(),
        startDate: data.targetDate,
        endDate: endDate || data.targetDate,
        apiUsed: true,
        readings: {} as Record<string, any[]>
      };

      for (const [utilityType, utilityData] of Object.entries(data.readings)) {
        if (Array.isArray(utilityData) && utilityData.length > 0) {
          const firstReading = utilityData[0] as any;
          const outputKey = firstReading?.UtilityType?.toLowerCase().replace(/\s+/g, '_') || utilityType.toLowerCase().replace(/\s+/g, '_');
          output.readings[outputKey] = utilityData;
        } else {
          const outputKey = utilityType.toLowerCase().replace(/\s+/g, '_');
          output.readings[outputKey] = [];
        }
      }

      const dateRange = startDate === endDate || !endDate ? startDate : `${startDate}_to_${endDate}`;
      const filename = `utility-readings-${dateRange}.json`;
      const filepath = path.join(this.outputDir, filename);
      fs.writeFileSync(filepath, JSON.stringify(output, null, 2));
      console.log(`\n✅ Utility readings saved to ${filepath}`);

      const summary = {
        success: true,
        timestamp: new Date().toISOString(),
        startDate: data.targetDate,
        endDate: endDate || data.targetDate,
        apiUsed: true,
        metersFound: Object.values(output.readings).reduce((sum, readings) => sum + readings.length, 0),
        loginVerified: true,
        utilitiesFound: Object.keys(output.readings),
        totalReadings: Object.values(output.readings).reduce((sum, readings) => sum + readings.length, 0),
        utilityDetails: Object.entries(output.readings).map(([utility, readings]) => ({
          utility: utility,
          readingCount: readings.length,
          hasData: readings.length > 0
        }))
      };

      const summaryFile = path.join(this.outputDir, 'utility-scrape-summary.json');
      fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
      console.log(`✅ Summary saved to ${summaryFile}`);

      console.log('\n📊 Utility Scraping Summary:');
      console.log(`   Date range: ${summary.startDate} to ${summary.endDate}`);
      console.log(`   API used: ${summary.apiUsed ? 'Yes' : 'No'}`);
      console.log(`   Meters found: ${summary.metersFound}`);
      console.log(`   Utilities found: ${summary.utilitiesFound.join(', ')}`);
      console.log(`   Total readings: ${summary.totalReadings}`);

      summary.utilityDetails.forEach(item => {
        const status = item.hasData ? `✅ ${item.readingCount} readings` : '❌ No data';
        console.log(`   - ${item.utility}: ${status}`);
      });

      return data;

    } catch (error) {
      console.error('\n❌ Scraping failed:', (error as Error).message);

      const errorSummary = {
        success: false,
        timestamp: new Date().toISOString(),
        startDate: startDate,
        endDate: endDate,
        error: (error as Error).message,
        stack: (error as Error).stack
      };

      const errorFile = path.join(this.outputDir, 'utility-scrape-error.json');
      fs.writeFileSync(errorFile, JSON.stringify(errorSummary, null, 2));
      console.log(`Error details saved to ${errorFile}`);

      throw error;
    }
  }
}