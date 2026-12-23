import * as path from 'path';
import Mocha = require('mocha');

const mocha = new Mocha({
	ui: 'tdd',
	color: true
});

[
	'commandArgs.test.js',
	'exclude.test.js',
	'overflow.test.js'
].forEach(file => {
	mocha.addFile(path.join(__dirname, file));
});

mocha.run(failures => {
	process.exitCode = failures ? 1 : 0;
});
