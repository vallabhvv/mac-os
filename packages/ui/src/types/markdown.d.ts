// Declare markdown file imports with ?raw suffix
declare module '*.md?raw' {
    const content: string;
    export default content;
}

declare module '@root/*.md?raw' {
    const content: string;
    export default content;
}

// Raw text imports of Rust sources (used by tests that inspect embedded strings).
declare module '*.rs?raw' {
    const content: string;
    export default content;
}
