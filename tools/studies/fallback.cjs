const fs = require("fs");
const compiler = require("@webgpu/glslang")();
for (const path of process.argv.slice(2)) {
  const src = fs.readFileSync(path, "utf8").replace("void main(){}", `
layout(location=0) out vec4 outPixel;
void main(){outPixel=studyRun(gl_FragCoord.xy,vec2(1.),vec4(1.),vec2(0.));}`);
  try {
    fs.writeFileSync(path+".spv",compiler.compileGLSL(src, "fragment", true));
  } catch {console.log(path);}
}
