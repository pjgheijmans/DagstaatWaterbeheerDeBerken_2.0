/** @type {import('jest').Config} */
module.exports = {
    preset: 'ts-jest',
    testEnvironment: 'node',
    roots: ['<rootDir>/test'],
    // test/e2e bevat Playwright-specs (@playwright/test); die draaien NIET onder Jest.
    testPathIgnorePatterns: ['/node_modules/', '<rootDir>/test/e2e/'],
    transform: {
        '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }],
    },
    // De backend is naar PHP gemigreerd; deze Jest-suite test nu de frontend (jsdom).
    collectCoverageFrom: ['frontend/js/**/*.js'],
    coverageDirectory: 'coverage',
};
