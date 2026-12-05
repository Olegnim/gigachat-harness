import { readAsar } from 'app-builder-lib/out/asar/asar.js'
const a = await readAsar(process.argv[1])
const body = (await a.readFile('lib/main.js')).toString('utf8')
console.log('bytes', body.length)
console.log('has_home_fix', body.includes('GigaChat Harness'), 'has_dsh_home', body.includes('DSH_HOME'))