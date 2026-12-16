import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DesignGuardEngine } from '@madhavsharmaofficial/design-guard-core';
import { KotlinAdapter, SwiftAdapter } from './index.js';

describe('SwiftAdapter (tree-sitter)', () => {
  it('flags raw SwiftUI Button, Color hex, missing accessibilityLabel, and migrates foregroundColor', async () => {
    const engine = new DesignGuardEngine().registerAdapter(SwiftAdapter);
    const swiftCode = `
import SwiftUI

struct CardView: View {
  var body: some View {
    VStack {
      Image("hero")
      Button("Save") { }
        .foregroundColor(Color(hex: "#3b82f6"))
    }
  }
}
`;
    const mig = await engine.migrateContent('CardView.swift', swiftCode, {
      framework: 'swift',
      toVersion: '6',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('a11y/swiftui-image-label'));
    assert.ok(ids.includes('swiftui/no-deprecated-foreground-color'));
    assert.ok(mig.updatedContent.includes('.foregroundStyle('));
  });

  it('produces zero false positives on compliant SwiftUI views', async () => {
    const engine = new DesignGuardEngine().registerAdapter(SwiftAdapter);
    const cleanSwift = `
import SwiftUI

struct CleanCardView: View {
  var body: some View {
    VStack {
      Image("hero")
        .accessibilityLabel("Hero banner")
      DSButton("Save") { }
        .foregroundStyle(Color.primary)
    }
  }
}
`;
    const res = await engine.checkContent('CleanCardView.swift', cleanSwift);
    assert.ok(res);
    assert.equal(res.diagnostics.length, 0);
  });
});

describe('KotlinAdapter (tree-sitter)', () => {
  it('flags Compose Button, Color(0xFF...), 16.dp, null contentDescription, and migrates Material 2 -> 3', async () => {
    const engine = new DesignGuardEngine().registerAdapter(KotlinAdapter);
    const kotlinCode = `
package com.example.ui

import androidx.compose.material.Button
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

@Composable
fun CardScreen() {
  val pad = 16.dp
  Image(painter = hero, contentDescription = null)
  Button(onClick = {}) {
    Text(color = Color(0xFF3B82F6))
  }
}
`;
    const mig = await engine.migrateContent('CardScreen.kt', kotlinCode, {
      framework: 'kotlin',
      toVersion: 'material3',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('compose/material2-to-material3'));
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('token/no-hardcoded-spacing'));
    assert.ok(ids.includes('a11y/compose-content-description'));
    assert.ok(mig.updatedContent.includes('import androidx.compose.material3.Button'));
  });

  it('produces zero false positives on compliant Material 3 Compose screens', async () => {
    const engine = new DesignGuardEngine().registerAdapter(KotlinAdapter);
    const cleanKotlin = `
package com.example.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Modifier

@Composable
fun CleanCardScreen() {
  Image(painter = hero, contentDescription = "Hero")
  DSButton(onClick = {}) {
    DSText(color = MaterialTheme.colorScheme.primary)
  }
}
`;
    const res = await engine.checkContent('CleanCardScreen.kt', cleanKotlin);
    assert.ok(res);
    assert.equal(res.diagnostics.length, 0);
  });
});
