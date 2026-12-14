#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const args = process.argv.slice(2)
const skill = path.join(__dirname, 'skills', 'scenewright')
if (args[0] === 'skill') {
  if (args.length === 2 && args[1] === 'path') {
    console.log(skill)
  } else if (args.length === 3 && args[1] === 'install') {
    const dest = path.resolve(args[2], 'scenewright')
    try {
      fs.mkdirSync(path.dirname(dest), {recursive: true})
      fs.mkdirSync(dest)
      fs.cpSync(skill, dest, {recursive: true, force: false, errorOnExist: true})
      console.log('Installed SceneWright skill in ' + dest)
    } catch (err) {
      console.error(err.code === 'EEXIST' ? 'Refusing to overwrite ' + dest : err.message)
      process.exitCode = 1
    }
  } else {
    console.error('Usage: sw skill path | sw skill install <skills-directory>')
    process.exitCode = 2
  }
} else {
  const child = spawn(path.join(__dirname, 'native', 'sw'), args, {
    stdio: 'inherit', env: {...process.env, SW_LIB: path.join(__dirname, 'lib')}
  })
  child.on('error', err => { console.error(err.message); process.exitCode = 1 })
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal)
    else process.exitCode = code
  })
}
