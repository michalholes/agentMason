import test from 'node:test';
import assert from 'node:assert/strict';
import {patternForPrefix,prefixFromPattern,unknownPrefixSuggestions,suggestedProfile,newProfileDraft,observedPackageIds} from '../profile-prefixes.js';
import {packageFromTitle,profile} from '../profiles.js';
const tab=(id,title,project='g-p-example')=>({url:'https://chatgpt.com/g/'+project+'/c/'+id,title});
test('prefix is case insensitive; legacy regex stays unchanged',()=>{
  const pattern=patternForPrefix(' ex2 ');
  assert.equal(pattern,'\\bEX2-\\d+\\b');
  assert.equal(packageFromTitle('Resume ex2-123',{pattern}),'EX2-123');
  assert.equal(prefixFromPattern('\\bEX-\\d{3}\\b'),'EX');
  assert.equal(prefixFromPattern('(?:EX|DEMO)-\\d+'),'');
  assert.throws(()=>patternForPrefix('EX.*'));
});
test('suggestions are deduplicated and omit known and ambiguous IDs',()=>{
  const tabs=[tab('1','Resume NEW-123'),tab('2','new-456'),tab('3','EX-123'),tab('4','OTHER-12 and UNKNOWN-1'),tab('5','ALT-12'),{url:'https://example.invalid/',title:'IGNORE-1'}];
  const profiles=[{pattern:'\\bEX-\\d{3}\\b'},{pattern:'(?:ALT|DEMO)-\\d+'}];
  assert.deepEqual(unknownPrefixSuggestions(tabs,profiles),[{prefix:'NEW',count:2,project:'g-p-example'}]);
  assert.deepEqual(unknownPrefixSuggestions(tabs,profiles,['NEW']),[]);
});
test('cross-project suggestions do not infer a project binding',()=>{
  const tabs=[tab('1','NEW-1','g-p-one'),tab('2','NEW-2','g-p-two')];
  assert.deepEqual(unknownPrefixSuggestions(tabs,[]),[{prefix:'NEW',count:2,project:''}]);
});
test('prefilled draft is not eligible for automatic registration or save without required fields',()=>{
  const p=suggestedProfile({prefix:'NEW',project:'g-p-example'});
  assert.equal(p.pattern,'\\bNEW-\\d+\\b');
  assert.equal(p.project,'g-p-example');
  assert.equal(p.autoRegister,false);
  assert.equal(p.autoStart,false);
  assert.throws(()=>profile(p));
  const saved=profile({...p,id:'synthetic',name:'Example',github:{...p.github,repo:'example/project',path:'queue.json'}});
  assert.equal(saved.autoRegister,false);
  assert.equal(saved.autoStart,false);
});

test('short, overlapping and long prefixes stay distinct',()=>{
  for(const prefix of ['A','AM','ABC','PROJECT']){
    const pattern=patternForPrefix(prefix.toLowerCase());
    assert.equal(prefixFromPattern(pattern),prefix);
    assert.equal(packageFromTitle('Resume '+prefix.toLowerCase()+'-123',{pattern}),prefix+'-123');
    for(const other of ['A','AM','ABC','PROJECT'].filter(x=>x!==prefix)){
      assert.equal(packageFromTitle(other+'-123',{pattern}),null);
    }
  }
  const tabs=[tab('1','a-1'),tab('2','am-2'),tab('3','abc-3'),tab('4','project-4')];
  assert.deepEqual(unknownPrefixSuggestions(tabs,[{pattern:patternForPrefix('A')},{pattern:patternForPrefix('AM')}]).map(x=>x.prefix),['ABC','PROJECT']);
});

test('duplicate tabs count once per canonical conversation, including URL variants',()=>{
  const first=tab('one','PROJECT-123');
  const second=tab('two','PROJECT-456');
  assert.deepEqual(unknownPrefixSuggestions([first,{...first},{...first,url:first.url+'/?src=fixture'},second],[]),
    [{prefix:'PROJECT',count:2,project:'g-p-example'}]);
  assert.deepEqual(unknownPrefixSuggestions([first,{...first,url:'https://chatgpt.com/c/one'}],[]),
    [{prefix:'PROJECT',count:1,project:''}]);
});

test('manual New uses the same unambiguous local prefix and project as suggestion setup',()=>{
  const tabs=[tab('1','Resume au-005'),tab('2','AU-006')];
  const p=newProfileDraft(tabs,[]);
  assert.equal(prefixFromPattern(p.pattern),'AU');
  assert.equal(p.project,'g-p-example');
  assert.equal(p.github.repo,'');
  assert.equal(p.autoRegister,false);
  assert.deepEqual(observedPackageIds(tabs,p),['AU-005','AU-006']);
  assert.equal(newProfileDraft([...tabs,tab('3','OTHER-001')],[]).pattern,'');
  assert.equal(newProfileDraft([],[]).pattern,'');
});
test('observed IDs are scoped to the selected project and ignore ambiguous titles',()=>{
  const tabs=[tab('1','PROJECT-01'),tab('2','PROJECT-02 PROJECT-03'),tab('3','PROJECT-04','g-p-other')];
  const p=suggestedProfile({prefix:'PROJECT',project:'g-p-example'});
  assert.deepEqual(observedPackageIds(tabs,p),['PROJECT-01']);
});
