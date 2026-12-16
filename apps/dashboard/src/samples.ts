export type FrameworkId =
  | 'react'
  | 'nextjs'
  | 'react-native'
  | 'svelte'
  | 'vue'
  | 'swift'
  | 'kotlin'
  | 'flutter';

export interface FrameworkSample {
  id: FrameworkId;
  label: string;
  filePath: string;
  fromVersion: string;
  toVersion: string;
  code: string;
}

export const FRAMEWORK_SAMPLES: FrameworkSample[] = [
  {
    id: 'nextjs',
    label: 'Next.js (14 → 16 SSR)',
    filePath: 'app/dashboard/page.tsx',
    fromVersion: '14',
    toVersion: '16',
    code: `import Image from 'next/legacy/image';
import { cookies } from 'next/headers';

export default async function DashboardPage() {
  const cookieStore = cookies();
  const viewportWidth = window.innerWidth;
  return (
    <main style={{ background: '#3b82f6', padding: '16px' }}>
      <Image src="/hero.png" alt="Dashboard" width={600} height={300} />
      <Button isDisabled variant="primary">Sync ({viewportWidth})</Button>
    </main>
  );
}`,
  },
  {
    id: 'react',
    label: 'React (v19 Governance)',
    filePath: 'src/ActionCard.tsx',
    fromVersion: '18',
    toVersion: '19',
    code: `import React from 'react';

export function ActionCard() {
  return (
    <div style={{ color: '#3b82f6', padding: '16px' }}>
      <img src="/preview.png" />
      <Button isDisabled variant="primary">Publish</Button>
      <button>Cancel</button>
    </div>
  );
}`,
  },
  {
    id: 'react-native',
    label: 'React Native (0.74 → 0.84)',
    filePath: 'src/Profile.native.tsx',
    fromVersion: '0.74',
    toVersion: '0.84',
    code: `import React from 'react';
import { TouchableOpacity, Image, AsyncStorage, StyleSheet } from 'react-native';

export function Profile() {
  return (
    <TouchableOpacity style={styles.btn}>
      <Image source={{ uri: 'https://example.com/avatar.png' }} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: { backgroundColor: '#3b82f6' }
});`,
  },
  {
    id: 'svelte',
    label: 'Svelte (3 → 5 Runes)',
    filePath: 'src/Counter.svelte',
    fromVersion: '3',
    toVersion: '5',
    code: `<script>
  export let count = 0;
  $: doubled = count * 2;
</script>

<button on:click={() => count++}>Count: {doubled}</button>
<img src="/logo.png" />

<style>
  button {
    background: #3b82f6;
  }
</style>`,
  },
  {
    id: 'vue',
    label: 'Vue (2 → 3 SFC)',
    filePath: 'src/Panel.vue',
    fromVersion: '2',
    toVersion: '3',
    code: `<template>
  <div>
    <Modal :title.sync="pageTitle" />
    <li v-for="item in items">{{ item }}</li>
    <img src="/banner.png" />
    <button>Submit</button>
  </div>
</template>

<style scoped>
div {
  color: #3b82f6;
}
</style>`,
  },
  {
    id: 'swift',
    label: 'Swift (SwiftUI)',
    filePath: 'Sources/CardView.swift',
    fromVersion: '5',
    toVersion: '6',
    code: `import SwiftUI

struct CardView: View {
  var body: some View {
    VStack {
      Image("hero")
      Button("Save") { }
        .foregroundColor(Color(hex: "#3b82f6"))
    }
  }
}`,
  },
  {
    id: 'kotlin',
    label: 'Kotlin (Jetpack Compose)',
    filePath: 'app/src/CardScreen.kt',
    fromVersion: 'material2',
    toVersion: 'material3',
    code: `package com.example.ui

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
}`,
  },
  {
    id: 'flutter',
    label: 'Flutter & Flutter Web (Dart)',
    filePath: 'lib/card_widget.dart',
    fromVersion: '2',
    toVersion: '3',
    code: `import 'dart:html' as html;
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
          Image.network('https://example.com/hero.png'),
          RaisedButton(onPressed: () {}, child: Text('Save ($href)')),
        ],
      ),
    );
  }
}`,
  },
];
