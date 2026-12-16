import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DesignGuardEngine } from '@madhavsharmaofficial/design-guard-core';
import { FlutterAdapter, KotlinAdapter, SwiftAdapter } from './index.js';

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

describe('FlutterAdapter (tree-sitter)', () => {
  it('flags raw Flutter widgets, Color/EdgeInsets tokens, missing semanticLabel, unguarded web globals, and migrates RaisedButton/FlatButton', async () => {
    const engine = new DesignGuardEngine().registerAdapter(FlutterAdapter);
    const dartCode = `
import 'dart:html' as html;
import 'package:flutter/material.dart';

class CardWidget extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final href = html.window.location.href;
    return Container(
      padding: EdgeInsets.all(16),
      color: Color(0xFF3B82F6),
      child: Column(
        children: [
          Image.network('https://example.com/a.png'),
          RaisedButton(onPressed: () {}, child: Text('Old')),
          FlatButton(onPressed: () {}, child: Text('Flat')),
          ElevatedButton(onPressed: () {}, child: Text('Save ($href)')),
          TextField(),
        ],
      ),
    );
  }
}
`;
    const mig = await engine.migrateContent('lib/card_widget.dart', dartCode, {
      framework: 'flutter',
      toVersion: '3',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('ssr/no-browser-globals-in-ssr'));
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('token/no-hardcoded-spacing'));
    assert.ok(ids.includes('a11y/flutter-image-label'));
    assert.ok(ids.includes('flutter/no-deprecated-raised-button'));
    assert.ok(ids.includes('flutter/no-deprecated-flat-button'));
    assert.ok(mig.updatedContent.includes('ElevatedButton('));
    assert.ok(mig.updatedContent.includes('TextButton('));
    assert.ok(!mig.updatedContent.includes('RaisedButton('));
    assert.ok(!mig.updatedContent.includes('FlatButton('));
  });

  it('produces zero false positives on compliant Flutter & kIsWeb-guarded Flutter Web widgets', async () => {
    const engine = new DesignGuardEngine().registerAdapter(FlutterAdapter);
    const cleanDart = `
import 'dart:html' as html;
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:design_system/design_system.dart';

class CleanCardWidget extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final host = kIsWeb ? html.window.location.host : 'native';
    return Semantics(
      label: 'Hero',
      child: Column(
        children: [
          Image.asset('assets/hero.png', semanticLabel: 'Hero'),
          DSButton(label: 'Save ($host)', onPressed: () {}),
        ],
      ),
    );
  }
}
`;
    const res = await engine.checkContent('lib/clean_card_widget.dart', cleanDart);
    assert.ok(res);
    assert.equal(res.diagnostics.length, 0);
  });

  it('catches const/new widgets, *.icon, CupertinoButton.filled, negated kIsWeb, and sibling Semantics while avoiding false positives on DS classes & conditional imports', async () => {
    const engine = new DesignGuardEngine().registerAdapter(FlutterAdapter);
    const edgeDart = `
import 'dart:html' as html;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/cupertino.dart';

class EdgeWidget extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    if (!kIsWeb) {
      html.window.alert('bug-on-mobile');
    }
    return const Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        children: [
          const Color(0xFF3B82F6),
          const Image(image: AssetImage('a.png'), semanticLabel: null),
          Semantics(label: 'Other', child: Text('Sibling')),
          ElevatedButton.icon(onPressed: null, icon: Icon(Icons.add), label: Text('Add')),
          CupertinoButton.filled(onPressed: null, child: Text('Cupertino')),
          new OutlineButton(onPressed: null, child: Text('Legacy')),
          TextFormField(),
        ],
      ),
    );
  }
}

@immutable
class DSButton extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final safe = Color(myColorVar);
    final pad = EdgeInsets.all(items[4]);
    return ElevatedButton(onPressed: () {}, child: Text('$safe $pad'));
  }
}
`;
    const mig = await engine.migrateContent('lib/edge_widget.dart', edgeDart, {
      framework: 'flutter',
      toVersion: '3',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('ssr/no-browser-globals-in-ssr'));
    assert.ok(ids.includes('token/no-hardcoded-spacing'));
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('a11y/flutter-image-label'));
    assert.ok(ids.includes('flutter/no-deprecated-outline-button'));
    assert.ok(mig.updatedContent.includes('new OutlinedButton('));
    // @immutable class DSButton should not be flagged for ds/no-raw-element, nor Color(myColorVar) / items[4]
    const dsLineDiags = mig.diagnostics.filter((d) => d.span.line >= 30);
    assert.equal(dsLineDiags.length, 0);

    const conditionalImportDart = `
import 'stub.dart' if (dart.library.html) 'dart:html';
void safeFn() {
  final window = 'pane';
  print(window.length);
}
`;
    const safeRes = await engine.checkContent('lib/safe_web.dart', conditionalImportDart);
    assert.ok(safeRes);
    assert.equal(safeRes.diagnostics.length, 0);
  });

  it('handles if/else/ternary kIsWeb guards and prefixed/generic Flutter calls accurately', async () => {
    const engine = new DesignGuardEngine().registerAdapter(FlutterAdapter);
    const guardedWebDart = `
import 'dart:html' as html;
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart' as w;

void webGuards() {
  if (kIsWeb) {
    html.window.alert('ok');
  }
  if (!kIsWeb) {
    print('native');
  } else {
    html.window.alert('ok');
  }
  final a = kIsWeb ? Uri.parse(html.window.location.href) : null;
  final b = !kIsWeb ? null : Uri.parse(html.window.location.href);
  if (!kIsWeb) return;
  html.window.alert('ok-after-return $a $b');
}
`;
    const guardedRes = await engine.checkContent('lib/guarded_web.dart', guardedWebDart);
    assert.ok(guardedRes);
    assert.equal(guardedRes.diagnostics.length, 0);

    const prefixedGenericDart = `
import 'package:flutter/material.dart' as mat;

Widget buildPrefixed() {
  const c = mat.Color(0xFF3B82F6);
  const p = mat.EdgeInsets.all(16);
  return mat.ElevatedButton(
    onPressed: () {},
    child: RaisedButton<int>(onPressed: () {}, child: mat.Text('$c $p')),
  );
}
`;
    const mig = await engine.migrateContent('lib/prefixed.dart', prefixedGenericDart, {
      framework: 'flutter',
      toVersion: '3',
    });
    assert.ok(mig);
    const ids = mig.diagnostics.map((d) => d.ruleId);
    assert.ok(ids.includes('token/no-hardcoded-color'));
    assert.ok(ids.includes('token/no-hardcoded-spacing'));
    assert.ok(ids.includes('ds/no-raw-element'));
    assert.ok(ids.includes('flutter/no-deprecated-raised-button'));
    assert.ok(mig.updatedContent.includes('ElevatedButton<int>('));
  });
});
