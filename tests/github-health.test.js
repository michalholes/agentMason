import test from 'node:test';
import assert from 'node:assert/strict';
import {retryDeadline,normalizeGithubHealth,recordGithubResponse,githubBackoffActive,githubHttpError} from '../github-health.js';
const now=1_800_000_000_000;
const response=(status,headers={})=>({status,ok:status>=200&&status<300,headers:{get:key=>headers[key]??null}});
test('Retry-After seconds and reset epoch use the later valid deadline',()=>{
 assert.equal(retryDeadline(response(429,{'retry-after':'90','x-ratelimit-reset':String(now/1000+120)}),now),now+120_000);
 assert.equal(retryDeadline(response(403,{'retry-after':'90'}),now),now+90_000);
});
test('HTTP-date Retry-After and absent or invalid headers',()=>{
 assert.equal(retryDeadline(response(429,{'retry-after':new Date(now+120_000).toUTCString()}),now),now+120_000);
 assert.equal(retryDeadline(response(429,{'retry-after':'invalid'}),now),now+60_000);
 assert.equal(retryDeadline(response(429),now),now+60_000);
});
test('ordinary forbidden or successful responses do not create an artificial backoff',()=>{
 assert.equal(retryDeadline(response(403),now),null);
 assert.equal(retryDeadline(response(200,{'x-ratelimit-remaining':'1'}),now),null);
 assert.equal(retryDeadline(response(200),now),null);
});
test('successful exhaustion establishes backoff and later responses cannot shorten it',()=>{
 const h=normalizeGithubHealth();
 recordGithubResponse(h,response(200,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(now/1000+240)}),now);
 recordGithubResponse(h,response(429,{'retry-after':'30'}),now);
 assert.equal(h.backoffUntil,now+240_000);
 assert.ok(githubBackoffActive(normalizeGithubHealth(JSON.parse(JSON.stringify(h))),now+239_999));
 assert.ok(!githubBackoffActive(h,now+240_000));
 recordGithubResponse(h,response(200),now+240_000);assert.equal(h.backoffUntil,null);
});
test('health defaults and errors contain no server body or credential',()=>{
 assert.deepEqual(normalizeGithubHealth({lastSuccessAt:-1,backoffUntil:'120',lastError:123}),{lastSuccessAt:null,backoffUntil:null,lastError:null});
 const h=normalizeGithubHealth({lastSuccessAt:now-1000});
 recordGithubResponse(h,response(401),now);
 assert.equal(h.lastSuccessAt,now-1000);assert.equal(h.lastError,githubHttpError(401));assert.match(h.lastError,/credentials/);
});
