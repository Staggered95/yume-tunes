#!/bin/bash

DIR="${1:-.}"
OUTPUT="combined.js"

find "$DIR" -type f -name "*.js" ! -name "$OUTPUT" -print0 |
  while IFS= read -r -d '' file; do
    echo "/* =================================================="
    echo " * FILE: $file"
    echo " * ================================================== */"
    cat "$file"
    echo -e "\n\n"
  done >"$OUTPUT"

echo "Combined files into $OUTPUT"
